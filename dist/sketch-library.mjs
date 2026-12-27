// Libraries that a sketch can include without loading a file. They are written in the sketch
// language and drive the pins one level at a time, so that the bus exists in the circuit: it
// shows on the oscilloscope and fails when a wire or a pull-up is missing.
// A call to Object.method(a, b) runs Object__method__2 or Object__method.
import {lcdLibraries} from './lcd-library.mjs';
import {oledLibraries} from './oled-library.mjs';
export const sketchLibraries={
...lcdLibraries,...oledLibraries,
'SPI.h':{classes:{SPISettings:{}},source:`
float SPI__half = 1.25e-7;
uint8_t SPI__idle = 0, SPI__phase = 0, SPI__first = 1;
void SPI__begin() {
  digitalWrite(__SCK, SPI__idle); pinMode(__SCK, OUTPUT); pinMode(__MOSI, OUTPUT); pinMode(__MISO, INPUT);
  if (__AVR) { digitalWrite(__SS, HIGH); pinMode(__SS, OUTPUT); }
}
void SPI__end() { pinMode(__SCK, INPUT); pinMode(__MOSI, INPUT); }
void SPI__mode(int m) { SPI__idle = m >> 1; SPI__phase = m & 1; digitalWrite(__SCK, SPI__idle); }
void SPI__setDataMode(int m) { SPI__mode(m); }
void SPI__setBitOrder(int o) { SPI__first = o; }
void SPI__setClockDivider(int d) { SPI__half = d / 3.2e7; }
void SPI__setFrequency(float f) { SPI__half = 0.5 / f; }
void SPI__beginTransaction(int c) { SPI__half = 0.5 / __spi(c, 0); SPI__first = __spi(c, 1); SPI__mode(__spi(c, 2)); }
void SPI__endTransaction() { }
uint32_t SPI__shift(uint32_t v, int n) {
  uint32_t r = 0;
  for (int i = 0; i < n; i++) {
    int at = SPI__first ? n - 1 - i : i;
    if (SPI__phase) digitalWrite(__SCK, !SPI__idle);
    digitalWrite(__MOSI, (v >> at) & 1);
    __wait(SPI__half);
    if (SPI__phase) { if (digitalRead(__MISO)) r |= 1UL << at; digitalWrite(__SCK, SPI__idle); __wait(SPI__half); }
    else { digitalWrite(__SCK, !SPI__idle); __wait(SPI__half); if (digitalRead(__MISO)) r |= 1UL << at; digitalWrite(__SCK, SPI__idle); }
  }
  return r;
}
uint8_t SPI__transfer__1(uint8_t v) { return SPI__shift(v, 8); }
uint16_t SPI__transfer16(uint16_t v) { return SPI__shift(v, 16); }
void SPI__transfer__2(uint8_t *b, int n) { for (int k = 0; k < n; k++) b[k] = SPI__shift(b[k], 8); }
`},
'Wire.h':{classes:{},source:`
uint8_t Wire__out[__WIRE], Wire__in[__WIRE];
int Wire__sent = 0, Wire__got = 0, Wire__next = 0, Wire__address = 0, Wire__sda = __SDA, Wire__scl = __SCL;
float Wire__half = 5e-6;
bool Wire__held = false;
void Wire__begin__0() { __drive(Wire__sda, 2); __drive(Wire__scl, 2); __wait(Wire__half); }
void Wire__begin__2(int sda, int scl) { Wire__sda = sda; Wire__scl = scl; Wire__begin__0(); }
void Wire__begin__3(int sda, int scl, float f) { Wire__half = 0.5 / f; Wire__begin__2(sda, scl); }
void Wire__setSDA(int p) { Wire__sda = p; }
void Wire__setSCL(int p) { Wire__scl = p; }
void Wire__setClock(float f) { Wire__half = 0.5 / f; }
void Wire__end() { }
bool Wire__clock(bool b) {
  __drive(Wire__scl, 0); __drive(Wire__sda, b ? 2 : 0); __wait(Wire__half);
  __drive(Wire__scl, 2); __wait(Wire__half);
  return digitalRead(Wire__sda);
}
bool Wire__start() {
  if (Wire__held) Wire__clock(true);
  if (!digitalRead(Wire__sda) || !digitalRead(Wire__scl)) return false;
  __drive(Wire__sda, 0); __wait(Wire__half);
  return true;
}
void Wire__stop() { Wire__clock(false); __drive(Wire__sda, 2); __wait(Wire__half); Wire__held = false; }
bool Wire__put(int v) { for (int i = 7; i >= 0; i--) Wire__clock((v >> i) & 1); return !Wire__clock(true); }
int Wire__take(bool more) { int v = 0; for (int i = 0; i < 8; i++) v = (v << 1) | Wire__clock(true); Wire__clock(!more); return v; }
void Wire__beginTransmission(int a) { Wire__address = a; Wire__sent = 0; }
int Wire__write__1(int v) { if (Wire__sent >= __WIRE) return 0; Wire__out[Wire__sent] = v; Wire__sent++; return 1; }
int Wire__write__2(uint8_t *b, int n) { int k = 0; while (k < n && Wire__write__1(b[k])) k++; return k; }
int Wire__endTransmission__1(bool stop) {
  if (!Wire__start()) return 4;
  int r = Wire__put(Wire__address << 1) ? 0 : 2;
  for (int k = 0; k < Wire__sent && r == 0; k++) if (!Wire__put(Wire__out[k])) r = 3;
  Wire__sent = 0;
  if (stop || r) Wire__stop(); else Wire__held = true;
  return r;
}
int Wire__endTransmission__0() { return Wire__endTransmission__1(true); }
int Wire__requestFrom__3(int a, int n, bool stop) {
  Wire__got = 0; Wire__next = 0;
  if (n > __WIRE) n = __WIRE;
  if (!Wire__start()) return 0;
  if (Wire__put((a << 1) | 1)) while (Wire__got < n) { Wire__in[Wire__got] = Wire__take(Wire__got < n - 1); Wire__got++; }
  if (stop || Wire__got == 0) Wire__stop(); else Wire__held = true;
  return Wire__got;
}
int Wire__requestFrom__2(int a, int n) { return Wire__requestFrom__3(a, n, true); }
int Wire__available() { return Wire__got - Wire__next; }
int Wire__read() { if (Wire__next >= Wire__got) return -1; Wire__next++; return Wire__in[Wire__next - 1]; }
int Wire__peek() { return Wire__next < Wire__got ? Wire__in[Wire__next] : -1; }
int Wire__readBytes(uint8_t *b, int n) { int k = 0; while (k < n && Wire__available()) { b[k] = Wire__read(); k++; } return k; }
`},
'OneWire.h':{classes:{OneWire:{}},source:`
uint8_t OneWire__rom[8];
int OneWire__conflict = 0;
bool OneWire__last = false;
bool OneWire__reset(int p) {
  __drive(p, 1); __wait(5e-6);
  if (!digitalRead(p)) return false;
  __drive(p, 0); __wait(4.8e-4); __drive(p, 1); __wait(7e-5);
  bool r = !digitalRead(p);
  __wait(4.1e-4);
  return r;
}
void OneWire__write_bit(int p, int v) {
  __drive(p, 0); __wait(v & 1 ? 1e-5 : 6.5e-5); __drive(p, 1); __wait(v & 1 ? 5.5e-5 : 5e-6);
}
int OneWire__read_bit(int p) {
  __drive(p, 0); __wait(3e-6); __drive(p, 1); __wait(1e-5);
  int r = digitalRead(p);
  __wait(5.3e-5);
  return r;
}
void OneWire__write(int p, int v) { for (int i = 0; i < 8; i++) OneWire__write_bit(p, v >> i); }
void OneWire__write__3(int p, int v, int power) { OneWire__write(p, v); }
int OneWire__read(int p) { int r = 0; for (int i = 0; i < 8; i++) if (OneWire__read_bit(p)) r |= 1 << i; return r; }
void OneWire__read_bytes(int p, uint8_t *b, int n) { for (int k = 0; k < n; k++) b[k] = OneWire__read(p); }
void OneWire__skip(int p) { OneWire__write(p, 0xCC); }
void OneWire__select(int p, uint8_t *a) { OneWire__write(p, 0x55); for (int k = 0; k < 8; k++) OneWire__write(p, a[k]); }
void OneWire__depower(int p) { }
void OneWire__reset_search(int p) { OneWire__conflict = 0; OneWire__last = false; for (int k = 0; k < 8; k++) OneWire__rom[k] = 0; }
bool OneWire__search(int p, uint8_t *a) {
  if (OneWire__last || !OneWire__reset(p)) { OneWire__reset_search(p); return false; }
  OneWire__write(p, 0xF0);
  int zero = 0;
  for (int n = 1; n <= 64; n++) {
    int k = (n - 1) / 8, bit = 1 << ((n - 1) % 8), one = OneWire__read_bit(p), other = OneWire__read_bit(p), way = one;
    if (one && other) { OneWire__reset_search(p); return false; }
    if (!one && !other) { way = n < OneWire__conflict ? (OneWire__rom[k] & bit) != 0 : n == OneWire__conflict; if (!way) zero = n; }
    if (way) OneWire__rom[k] |= bit; else OneWire__rom[k] &= ~bit;
    OneWire__write_bit(p, way);
  }
  OneWire__conflict = zero;
  OneWire__last = zero == 0;
  for (int k = 0; k < 8; k++) a[k] = OneWire__rom[k];
  return true;
}
uint8_t OneWire__crc8(int p, uint8_t *a, int n) {
  uint8_t c = 0;
  for (int k = 0; k < n; k++) { c ^= a[k]; for (int i = 0; i < 8; i++) c = c & 1 ? (c >> 1) ^ 0x8C : c >> 1; }
  return c;
}
uint8_t OneWire__crc8__2(uint8_t *a, int n) { return OneWire__crc8(0, a, n); }
`},
'DallasTemperature.h':{needs:['OneWire.h'],classes:{DallasTemperature:{}},source:`
int DallasTemperature__count = 0;
void DallasTemperature__begin(int p) {
  uint8_t a[8];
  DallasTemperature__count = 0;
  OneWire__reset_search(p);
  while (OneWire__search(p, a)) DallasTemperature__count++;
}
int DallasTemperature__getDeviceCount(int p) { return DallasTemperature__count; }
void DallasTemperature__setResolution(int p, int bits) {
  if (!OneWire__reset(p)) return;
  OneWire__skip(p); OneWire__write(p, 0x4E); OneWire__write(p, 75); OneWire__write(p, 70); OneWire__write(p, ((bits - 9) << 5) | 31);
}
void DallasTemperature__requestTemperatures(int p) {
  if (!OneWire__reset(p)) return;
  OneWire__skip(p); OneWire__write(p, 0x44);
  for (int k = 0; k < 160 && !OneWire__read_bit(p); k++) delay(5);
}
float DallasTemperature__getTempC(int p, uint8_t *a) {
  uint8_t d[9];
  if (!OneWire__reset(p)) return -127;
  OneWire__select(p, a); OneWire__write(p, 0xBE); OneWire__read_bytes(p, d, 9);
  if (OneWire__crc8(p, d, 8) != d[8]) return -127;
  int16_t raw = (d[1] << 8) | d[0];
  return raw / 16.0;
}
bool DallasTemperature__getAddress(int p, uint8_t *a, int index) {
  OneWire__reset_search(p);
  for (int k = 0; k <= index; k++) if (!OneWire__search(p, a)) return false;
  return true;
}
float DallasTemperature__getTempCByIndex(int p, int index) {
  uint8_t a[8];
  return DallasTemperature__getAddress(p, a, index) ? DallasTemperature__getTempC(p, a) : -127;
}
float DallasTemperature__getTempFByIndex(int p, int index) { return DallasTemperature__getTempCByIndex(p, index) * 1.8 + 32; }
`},
'DHT.h':{classes:{DHT:{extra:1}},constants:{DHT11:11,DHT22:22,DHT21:21,AM2302:22},source:`
uint8_t DHT__data[5];
int DHT__pin = -1;
uint32_t DHT__last = 0;
bool DHT__ok = false;
void DHT__begin(int p, int model) { pinMode(p, INPUT_PULLUP); }
bool DHT__read(int p, int model) {
  if (DHT__pin == p && millis() - DHT__last < 2000) return DHT__ok;
  DHT__pin = p; DHT__last = millis(); DHT__ok = false;
  digitalWrite(p, LOW); pinMode(p, OUTPUT); delay(model == 11 ? 20 : 2);
  pinMode(p, INPUT_PULLUP); __wait(1e-6);
  __until(p, LOW, 0.001); if (digitalRead(p)) return false;
  __until(p, HIGH, 0.001); if (!digitalRead(p)) return false;
  __until(p, LOW, 0.001); if (digitalRead(p)) return false;
  for (int k = 0; k < 5; k++) DHT__data[k] = 0;
  for (int k = 0; k < 40; k++) {
    __until(p, HIGH, 0.001); if (!digitalRead(p)) return false;
    uint32_t t = micros();
    __until(p, LOW, 0.001); if (digitalRead(p)) return false;
    if (micros() - t > 45) DHT__data[k / 8] |= 128 >> (k % 8);
  }
  DHT__ok = ((DHT__data[0] + DHT__data[1] + DHT__data[2] + DHT__data[3]) & 255) == DHT__data[4];
  return DHT__ok;
}
float DHT__readHumidity(int p, int model) {
  if (!DHT__read(p, model)) return NAN;
  return model == 11 ? DHT__data[0] + DHT__data[1] * 0.1 : (DHT__data[0] * 256L + DHT__data[1]) * 0.1;
}
float DHT__readTemperature(int p, int model) {
  if (!DHT__read(p, model)) return NAN;
  if (model == 11) return DHT__data[2] + DHT__data[3] * 0.1;
  float t = ((DHT__data[2] & 127) * 256L + DHT__data[3]) * 0.1;
  return DHT__data[2] & 128 ? -t : t;
}
float DHT__readTemperature__3(int p, int model, bool f) { float t = DHT__readTemperature(p, model); return f && !isnan(t) ? t * 1.8 + 32 : t; }
`},
'SoftwareSerial.h':{classes:{SoftwareSerial:{extra:1}},source:''},
'EEPROM.h':{classes:{},source:''},
// A servo keeps its pin, its pulse and the limits of attach(); the pulse itself comes out by hardware.
'Servo.h':{classes:{Servo:{state:true,first:-1,extra:3}},source:`
int Servo__attach(int &pin, int &us, int &low, int &high, int p, int a = 544, int b = 2400) { pin = p; low = a; high = b; if (!us) us = 1500; __servo(p, us); return 1; }
void Servo__writeMicroseconds(int &pin, int &us, int &low, int &high, int v) { if (!high) { low = 544; high = 2400; } us = constrain(v, low, high); if (pin >= 0) __servo(pin, us); }
void Servo__write(int &pin, int &us, int &low, int &high, int v) {
  if (!high) { low = 544; high = 2400; }
  Servo__writeMicroseconds(pin, us, low, high, v < 544 ? map(constrain(v, 0, 180), 0, 180, low, high) : v);
}
int Servo__readMicroseconds(int &pin, int &us, int &low, int &high) { return us; }
int Servo__read(int &pin, int &us, int &low, int &high) { return high ? map(us + 1, low, high, 0, 180) : 90; }
bool Servo__attached(int &pin, int &us, int &low, int &high) { return pin >= 0; }
void Servo__detach(int &pin, int &us, int &low, int &high) { if (pin >= 0) __servo(pin, 0); pin = -1; }
void Servo__setPeriodHertz(int &pin, int &us, int &low, int &high, int f) { }
`},
'ESP32Servo.h':{needs:['Servo.h'],classes:{Servo:{state:true,first:-1,extra:3}},source:''},
// Two or four wires, in the order of the Arduino library. step() returns when the motor got there.
'Stepper.h':{classes:{Stepper:{state:true,extra:6,types:['int','int','int','int','int','int','long']}},source:`
void Stepper__setSpeed(int &turn, int &a, int &b, int &c, int &d, int &at, int32_t &wait, long rpm) { wait = 60000000L / turn / rpm; }
void Stepper__out(int p, int v) { digitalWrite(p, v); pinMode(p, OUTPUT); }
void Stepper__step(int &turn, int &a, int &b, int &c, int &d, int &at, int32_t &wait, int n) {
  int left = abs(n), way = n > 0 ? 1 : 3;
  while (left > 0) {
    delayMicroseconds(wait);
    at = (at + way) & 3; left--;
    if (c || d) { Stepper__out(a, at == 0 || at == 3); Stepper__out(b, at == 1 || at == 2); Stepper__out(c, at == 0 || at == 1); Stepper__out(d, at == 2 || at == 3); }
    else { Stepper__out(a, at == 1 || at == 2); Stepper__out(b, at == 0 || at == 1); }
  }
}
`},
'TimerOne.h':{classes:{},source:''},
'MsTimer2.h':{classes:{},source:''},
};
// Reading numbers and blocks from a serial port, with the waiting time of setTimeout().
export const streamFunctions={names:/\.\s*(parseInt|parseFloat|readBytes|readBytesUntil|readString|readStringUntil|find|setTimeout|write)\s*\(/,source:`
void Stream__setTimeout(int s, uint32_t t) { __uart.limit(s, t); }
int Stream__next(int s) { if (!__uart.available(s)) __uart.wait(s, __uart.limit(s) * 0.001); return __uart.peek(s); }
int32_t Stream__parseInt(int s) {
  int c = Stream__next(s);
  while (c >= 0 && c != 45 && (c < 48 || c > 57)) { __uart.read(s); c = Stream__next(s); }
  if (c < 0) return 0;
  bool minus = c == 45; int32_t v = 0;
  if (minus) { __uart.read(s); c = Stream__next(s); }
  while (c >= 48 && c <= 57) { v = v * 10 + (c - 48); __uart.read(s); c = Stream__next(s); }
  return minus ? -v : v;
}
float Stream__parseFloat(int s) {
  int c = Stream__next(s);
  while (c >= 0 && c != 45 && c != 46 && (c < 48 || c > 57)) { __uart.read(s); c = Stream__next(s); }
  if (c < 0) return 0;
  bool minus = c == 45, point = false; float v = 0, part = 1;
  if (minus) { __uart.read(s); c = Stream__next(s); }
  while (c >= 48 && c <= 57 || c == 46 && !point) {
    if (c == 46) point = true; else { v = v * 10 + (c - 48); if (point) part = part * 0.1; }
    __uart.read(s); c = Stream__next(s);
  }
  return minus ? -v * part : v * part;
}
int Stream__readBytes(int s, uint8_t *b, int n) {
  for (int k = 0; k < n; k++) { if (Stream__next(s) < 0) return k; b[k] = __uart.read(s); }
  return n;
}
int Stream__readBytesUntil(int s, int end, uint8_t *b, int n) {
  for (int k = 0; k < n; k++) { int c = Stream__next(s); if (c < 0) return k; __uart.read(s); if (c == end) return k; b[k] = c; }
  return n;
}
String Stream__readString(int s) {
  String r;
  while (Stream__next(s) >= 0) r += (char)__uart.read(s);
  return r;
}
String Stream__readStringUntil(int s, char end) {
  String r;
  for (int c = Stream__next(s); c >= 0; c = Stream__next(s)) { __uart.read(s); if (c == end) return r; r += (char)c; }
  return r;
}
bool Stream__find(int s, const char *text) {
  int n = strlen(text), k = 0;
  while (k < n) {
    int c = Stream__next(s); if (c < 0) return false;
    __uart.read(s);
    // What was read may still be the beginning of the text, further on: "AAB" is in "AAAB".
    while (k && c != text[k]) {
      int j = k - 1;
      while (j) { int i = 0; while (i < j && text[i] == text[k - j + i]) i++; if (i == j) break; j--; }
      k = j;
    }
    if (c == text[k]) k++;
  }
  return true;
}
int Stream__write(int s, uint8_t *b, int n) { for (int k = 0; k < n; k++) __uart.write(s, b[k]); return n; }
`};
// Functions of the Arduino core that also work on the pins.
export const coreFunctions={names:/\b(pulseIn|shiftOut|shiftIn)\s*\(/,source:`
uint32_t pulseIn__3(int p, int v, uint32_t limit) {
  uint32_t start = micros();
  float left = limit * 1e-6;
  __until(p, !v, left); if (digitalRead(p) == v) return 0;
  __until(p, v, left); if (digitalRead(p) != v) return 0;
  uint32_t t = micros();
  __until(p, !v, left); if (digitalRead(p) == v || micros() - start > limit) return 0;
  return micros() - t;
}
uint32_t pulseIn__2(int p, int v) { return pulseIn__3(p, v, 1000000); }
void shiftOut(int d, int c, int order, uint8_t v) {
  for (int i = 0; i < 8; i++) { digitalWrite(d, order ? (v >> (7 - i)) & 1 : (v >> i) & 1); __wait(2e-6); digitalWrite(c, HIGH); __wait(2e-6); digitalWrite(c, LOW); }
}
uint8_t shiftIn(int d, int c, int order) {
  uint8_t r = 0;
  for (int i = 0; i < 8; i++) { digitalWrite(c, HIGH); __wait(2e-6); if (digitalRead(d)) r |= order ? 128 >> i : 1 << i; digitalWrite(c, LOW); __wait(2e-6); }
  return r;
}
`};
