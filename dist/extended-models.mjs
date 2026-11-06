import {buildElectromechanical} from './electromechanical-devices.mjs';
import {buildAnalog} from './analog-devices.mjs';
import {buildDigital} from './digital-devices.mjs';
import {buildKnown} from './known-components.mjs';
import {buildMicrocontroller} from './microcontroller.mjs';
import {buildLedStrip} from './led-strips.mjs';
import {buildControlled} from './control-devices.mjs';
import {buildPro} from './pro-devices.mjs';
export const buildExtended=(c,context)=>buildElectromechanical(c,context)||buildAnalog(c,context)||buildDigital(c,context)||buildKnown(c,context)||buildMicrocontroller(c,context)||buildLedStrip(c,context)||buildControlled(c,context)||buildPro(c,context);
