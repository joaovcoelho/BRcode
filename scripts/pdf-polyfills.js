/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// What pdf.js's legacy build still expects and an older Android System WebView lacks. The WebView gives its
// document-start polyfills to pages only, so both the preview page and its worker get these at build time.

module.exports =
  'if(!Promise.withResolvers)Promise.withResolvers=function(){let a,b;const p=new this((x,y)=>{a=x;b=y});return{promise:p,resolve:a,reject:b}};' +
  'if(!Promise.try)Promise.try=function(f,...a){return new this(r=>r(f(...a)))};' +
  'if(!URL.parse)URL.parse=(u,b)=>{try{return new URL(u,b)}catch{return null}};' +
  'if(!AbortSignal.any)AbortSignal.any=l=>{const c=new AbortController();for(const s of l){if(s.aborted){c.abort(s.reason);break}s.addEventListener("abort",()=>c.abort(s.reason),{once:true})}return c.signal};\n';
