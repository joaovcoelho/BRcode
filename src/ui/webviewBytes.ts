/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// ArrayBuffers in webview messages, page side. VS Code replaces each one with a reference
// {$$vscode_array_buffer_reference$$, index, view?} and sends the bytes next to the message. BRcode's
// message path is text, so the first reference to a buffer also carries its bytes as base64 `data`
// (sidecar side: src/sidecar/webviewBytes.ts).

// Position = WebviewMessageArrayBufferViewType in VS Code's extHost.protocol.ts.
const VIEW_TYPES =
  "['','Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array','Int32Array','Uint32Array','Float32Array','Float64Array','BigInt64Array','BigUint64Array']";

/** JS expression: (message) => JSON text. */
export const STRINGIFY_WITH_BYTES = `(function(m){var T=${VIEW_TYPES},seen=[];
function b64(b){var u=new Uint8Array(b),s='';for(var i=0;i<u.length;i+=32768){s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));}return btoa(s);}
function ref(b,view){var i=seen.indexOf(b),r={$$vscode_array_buffer_reference$$:true,index:i<0?seen.length:i};if(view){r.view=view;}if(i<0){seen.push(b);r.data=b64(b);}return r;}
return JSON.stringify(m,function(k,v){if(v instanceof ArrayBuffer){return ref(v);}
if(ArrayBuffer.isView(v)){var t=T.indexOf(v.constructor.name);if(t>0){return ref(v.buffer,{type:t,byteLength:v.byteLength,byteOffset:v.byteOffset});}}return v;});})`;

/** JS expression: (JSON text) => message. The loop: Uint8Array.from over a long string costs some 30 bytes of memory per byte. */
export const PARSE_WITH_BYTES = `(function(json){var T=${VIEW_TYPES},buffers={};
return JSON.parse(json,function(k,v){if(!v||typeof v!=='object'||!v.$$vscode_array_buffer_reference$$){return v;}
if(typeof v.data==='string'){var s=atob(v.data),u=new Uint8Array(s.length);for(var i=0;i<s.length;i++){u[i]=s.charCodeAt(i);}buffers[v.index]=u.buffer;}
var b=buffers[v.index];if(!v.view){return b;}
var C=window[T[v.view.type]];return new C(b,v.view.byteOffset,v.view.byteLength/C.BYTES_PER_ELEMENT);});})`;
