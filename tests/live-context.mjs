// What the live mode of the editor uses besides the page, for the tests that run its functions on their own.
import {liveWindow,viewTrace,LivePace} from '../dist/live.mjs';
import {unpackResult,readingAt} from '../dist/packed-series.mjs';
import {keepCopy,copyOf,removeCopies,returnCopies,projectGroups,copyKey} from '../dist/saved-projects.mjs';
import {projectsHtml} from '../dist/projects-ui.mjs';
import {keepFormulas,putFormula,followVariables} from '../dist/variables.mjs';
import {wholeOf} from '../dist/block-edits.mjs';
import {isBlock,withBlocks,worthOf} from '../dist/blocks.mjs';
import {insideResult} from '../dist/block-view.mjs';
import {fieldValue,readFormula} from '../dist/variables-ui.mjs';
export const liveContext=()=>({liveWindow,viewTrace,livePace:new LivePace(),liveShown:null,liveRest:0,renderLive(){},unpackResult,readingAt,keepCopy,copyOf,removeCopies,returnCopies,projectGroups,copyKey,projectsHtml,removedProjects:[],keepFormulas,putFormula,followVariables,fieldValue,readFormula,placedBlock:null,wholeOf,isBlock,withBlocks,worthOf,insideResult,blocksUi:{portField:()=>'',properties:()=>'',refresh(){},open(){},library:()=>({count:0,html:''})},variablesPanel:{html:()=>'',commitAll:()=>true,forget(){}}});
