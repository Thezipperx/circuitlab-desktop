import {buildElectromechanical} from './electromechanical-devices.mjs';
import {buildAnalog} from './analog-devices.mjs';
import {buildDigital} from './digital-devices.mjs';
import {buildKnown} from './known-components.mjs';
import {buildMicrocontroller} from './microcontroller.mjs';
import {buildLedStrip} from './led-strips.mjs';
import {buildControlled} from './control-devices.mjs';
import {buildPro} from './pro-devices.mjs';
import {buildSupply} from './supply-devices.mjs';
import {buildLogic} from './logic-devices.mjs';
import {buildArray} from './array-devices.mjs';
import {buildPower} from './power-devices.mjs';
import {buildCoupled} from './coupled-devices.mjs';
import {buildController} from './converter-control.mjs';
import {buildBus} from './bus-devices.mjs';
import {buildPanel} from './panel-devices.mjs';
const families=[buildElectromechanical,buildAnalog,buildDigital,buildKnown,buildMicrocontroller,buildLedStrip,buildControlled,buildPro,buildSupply,buildLogic,buildArray,buildPower,buildCoupled,buildController,buildBus,buildPanel];
// Each type belongs to one family: look for it once.
const familyOf=new Map();
export function buildExtended(c,context){
 const known=familyOf.get(c.type);if(known)return known(c,context);
 for(const build of families){const model=build(c,context);if(model){familyOf.set(c.type,build);return model;}}
 return null;
}
/** The builder of a type, once it has been used; before that, the one that finds it. */
export const builderOf=type=>familyOf.get(type)||buildExtended;
