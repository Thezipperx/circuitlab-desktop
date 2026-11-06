// CircuitLab: biblioteca educativa de funciones Arduino.
int inverted(int value) { return value ? LOW : HIGH; }
long adcToPwm(long adc, long maximum) { return map(adc, 0, maximum, 0, 255); }
