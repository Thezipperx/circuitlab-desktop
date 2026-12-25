// What the live mode of the editor uses besides the page, for the tests that run its functions on their own.
import {liveWindow,viewTrace,LivePace} from '../dist/live.mjs';
import {unpackResult,readingAt} from '../dist/packed-series.mjs';
export const liveContext=()=>({liveWindow,viewTrace,livePace:new LivePace(),liveShown:null,liveRest:0,renderLive(){},unpackResult,readingAt});
