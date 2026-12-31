/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useMemo, useRef, useState} from 'react';
import {AppState, StyleSheet, Text, View} from 'react-native';
import {WebView} from 'react-native-webview';
import {toAbs} from '../core/files';
import {isLightTheme} from '../host/themes';
import {toFileUri} from '../host/workspace';
import {syncOpened} from '../host/workingCopy';
import {literal} from './MarkdownView';
import {useChrome} from './shell/useChrome';
import {useEditorTabs, type GroupId, type Tab} from './useEditorTabs';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

/** VS Code's list (mediaPreview.ts) without svg, which has a source to show too (tabMenu.ts isSvg). */
const PICTURE = /\.(jpg|jpe|jpeg|png|bmp|gif|ico|webp|avif)$/i;
export const isPicture = (name: string): boolean => PICTURE.test(name);

const MAX_BYTES = 25 * 1024 * 1024;
const TOO_LARGE = 'The image is too large to preview (limit 25 MB).';
export const NO_COPY = 'This file is not copied into BRcode, so it cannot be previewed.';
const BROKEN = 'An error occurred while loading the image.';
/** Nothing tells the app that one file changed, so the shown picture is asked: a stat costs less than a frame. */
const POLL_MS = 1000;

/** VS Code's ByteSize.formatSize. */
export function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = bytes;
  let i = 0;
  for (; n >= 1024 && i < units.length - 1; i++) {
    n /= 1024;
  }
  return `${i ? n.toFixed(2) : n}${units[i]}`;
}

export type PictureInfo = {pixels: string; size: string};

/** The page: VS Code's zoom limits and steps (imageViewer.ts), with two fingers and a double tap for a phone. */
export function picturePage(light: boolean): string {
  const nonce = Math.random().toString(36).slice(2);
  const check = light ? '230,230,230' : '20,20,20';
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">' +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: data:; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'">` +
    `<style nonce="${nonce}">html,body{margin:0;height:100%;background:transparent}` +
    '#v{display:flex;box-sizing:border-box;height:100%;overflow:auto;touch-action:pan-x pan-y;user-select:none;-webkit-user-select:none}' +
    `img{margin:auto;flex-shrink:0;visibility:hidden;background:conic-gradient(rgb(${check}) 25%,transparent 25% 50%,rgb(${check}) 50% 75%,transparent 75%) 0 0/16px 16px}</style></head>` +
    `<body><div id="v"><img id="i" alt=""></div><script nonce="${nonce}">` +
    'var v=document.getElementById("v"),i=document.getElementById("i"),w=0,h=0,scale=0,ask=0;' +
    'var post=function(m){window.ReactNativeWebView.postMessage(JSON.stringify(m))};' +
    'var clamp=function(s){return Math.min(20,Math.max(0.1,s))};' +
    'var fit=function(){return Math.min(1,v.clientWidth/w,v.clientHeight/h)};' +
    // scale 0 is "the whole picture"; x and y are the point of the view that must not move.
    'function draw(s,x,y){if(!w)return;var was=i.getBoundingClientRect(),now=s||fit();' +
    'x=x===undefined?v.clientWidth/2:x;y=y===undefined?v.clientHeight/2:y;var px=(x-was.left)/was.width,py=(y-was.top)/was.height;' +
    'scale=s;i.style.width=w*now+"px";i.style.height=h*now+"px";i.style.imageRendering=now>=3?"pixelated":"auto";' +
    'if(!s){v.scrollTo(0,0);return}var is=i.getBoundingClientRect();v.scrollLeft+=is.left+px*is.width-x;v.scrollTop+=is.top+py*is.height-y}' +
    'function load(src){var n=++ask,next=new Image();next.src=src;next.decode().then(function(){if(n!==ask)return;' +
    'var first=!w;w=next.naturalWidth;h=next.naturalHeight;i.src=src;i.style.visibility="visible";if(first||!scale)draw(0);else draw(scale);post({w:w,h:h})},' +
    'function(){if(n===ask)post({broken:true})})}' +
    'var steps=[0.1,0.2,0.3,0.4,0.5,0.6,0.7,0.8,0.9,1,1.5,2,3,5,7,10,15,20];' +
    'function step(d){var c=scale||fit(),l=d>0?steps:steps.slice().reverse();var s=l.find(function(x){return d>0?x>c+1e-6:x<c-1e-6});draw(s||clamp(c))}' +
    'var gap=function(t){return Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY)},from=0,base=1,tap=0,tx=0,ty=0,moved=false;' +
    'v.addEventListener("touchstart",function(e){if(e.touches.length===2){from=gap(e.touches);base=scale||fit();moved=true}else{moved=false}},{passive:true});' +
    'v.addEventListener("touchmove",function(e){moved=true;if(e.touches.length!==2||!from)return;e.preventDefault();' +
    'var t=e.touches;draw(clamp(base*gap(t)/from),(t[0].clientX+t[1].clientX)/2,(t[0].clientY+t[1].clientY)/2)},{passive:false});' +
    'v.addEventListener("touchend",function(e){if(e.touches.length<2)from=0;if(moved||e.touches.length)return;var t=e.changedTouches[0],now=Date.now();' +
    'if(now-tap<350&&Math.hypot(t.clientX-tx,t.clientY-ty)<40){tap=0;draw(scale?0:clamp(fit()*2),t.clientX,t.clientY)}else{tap=now;tx=t.clientX;ty=t.clientY}});' +
    'addEventListener("resize",function(){if(!scale)draw(0)});post({ready:true});' +
    '</script></body></html>'
  );
}

type Shown = {zoom: (direction: 1 | -1) => void};
let shown: Shown | null = null;
/** "Image Preview: Zoom In" and "Zoom Out"; false when no picture is on screen. */
export function zoomPicture(direction: 1 | -1): boolean {
  shown?.zoom(direction);
  return !!shown;
}

export type Stat = {size: number; mtime: number} | null;
function statOf(abs: string): Promise<Stat> {
  const fs = require('../../specs/NativeBRCoreFS').default as {mirrorStat(root: string, rel: string): Promise<Stat>};
  const cut = abs.lastIndexOf('/');
  return fs.mirrorStat(abs.slice(0, cut), abs.slice(cut + 1)).catch(() => null);
}

/** The app's copy of the tab's file: undefined until looked at, null when the app keeps none. */
export function useFileStat(uri: string): {abs: string; stat: Stat | undefined} {
  const abs = toAbs(toFileUri(uri));
  const [stat, setStat] = useState<Stat | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const look = () =>
      statOf(abs).then(next => live && setStat(was => (was && next && was.size === next.size && was.mtime === next.mtime ? was : next)));
    // The user's folder may hold a newer file than the app's copy.
    void syncOpened(uri).catch(() => {}).then(look);
    const timer = setInterval(() => AppState.currentState !== 'background' && void look(), POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [abs, uri]);
  return {abs, stat};
}

type Props = {tab: Tab; group: GroupId; onInfo: (info: PictureInfo | null) => void};

/** A picture in its tab. Mount it with the tab's uri as key. */
export function ImagePreview({tab, group, onInfo}: Props) {
  const {tokens, themeId, z} = useChrome();
  const web = useRef<{injectJavaScript: (js: string) => void; requestFocus?: () => void} | null>(null);
  const {abs, stat} = useFileStat(tab.uri);
  const [ready, setReady] = useState(false);
  const [starts, setStarts] = useState(0);
  const [broken, setBroken] = useState(false);
  // Only an SVG can have unsaved text.
  const unsaved = useEditorTabs(s => s.dirty[tab.uri]?.text);
  const info = useRef(onInfo);
  info.current = onInfo;
  const page = useMemo(() => picturePage(isLightTheme(themeId)), [themeId]);

  useEffect(() => () => info.current(null), [abs]);

  const tooLarge = !!stat && stat.size > MAX_BYTES;
  useEffect(() => {
    if (ready && stat && !tooLarge) {
      setBroken(false);
      const file = `file://${encodeURI(abs).replace(/[?#]/g, encodeURIComponent)}?${stat.mtime}-${stat.size}`;
      const src = unsaved === undefined ? file : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(unsaved)}`;
      web.current?.injectJavaScript(`load(${literal(src)});true;`);
    }
  }, [ready, stat, tooLarge, abs, unsaved]);

  useEffect(() => {
    const mine: Shown = {zoom: direction => web.current?.injectJavaScript(`step(${direction});true;`)};
    shown = mine;
    return () => {
      shown = shown === mine ? null : shown;
    };
  }, []);

  const message = stat === null ? NO_COPY : tooLarge ? TOO_LARGE : broken ? BROKEN : null;
  return (
    <View testID={`image-preview-${group}`} style={[styles.fill, {backgroundColor: tokens.bg}]}>
      <AnyWebView
        key={`${themeId}${starts}`}
        ref={web}
        onRenderProcessGone={() => {
          setReady(false);
          setStarts(n => n + 1);
        }}
        testID="image-page"
        accessibilityLabel={`Image ${tab.name}`}
        style={[styles.page, !!message && styles.hidden]}
        originWhitelist={['file://*']}
        allowFileAccess
        javaScriptEnabled
        nestedScrollEnabled
        setBuiltInZoomControls={false}
        source={{html: page, baseUrl: 'file:///android_asset/'}}
        // Else a hardware key still types in the editor behind the page.
        onLoadEnd={() => web.current?.requestFocus?.()}
        onShouldStartLoadWithRequest={(req: {url: string}) => req.url === 'file:///android_asset/' || req.url === 'about:blank'}
        onMessage={(e: {nativeEvent: {data: string}}) => {
          const m = JSON.parse(e.nativeEvent.data) as {ready?: boolean; broken?: boolean; w?: number; h?: number};
          if (m.ready) {
            setReady(true);
          } else if (m.broken) {
            setBroken(true);
            info.current(null);
          } else if (stat) {
            setBroken(false);
            info.current({pixels: `${m.w}x${m.h}`, size: formatSize(stat.size)});
          }
        }}
      />
      {message ? <Text style={[styles.message, {color: tokens.fg, fontSize: z(14)}]}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  page: {flex: 1, backgroundColor: 'transparent'},
  hidden: {opacity: 0},
  message: {position: 'absolute', left: 24, right: 24, top: '40%', textAlign: 'center'},
});
