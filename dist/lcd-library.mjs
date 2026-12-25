// LiquidCrystal and LiquidCrystal_I2C, written in the sketch language: they move the same wires as the real
// ones, with the same waits, so the program is seen on the oscilloscope and a wrong wire shows garbage.
const names='a b c d e f g h i j k shown way wide'.split(' '),R=names.map(n=>'int &'+n).join(', '),P=names.join(', ');
const L=(name,params,body)=>`void LiquidCrystal__${name}(${R}${params?', '+params:''}) { ${body} }\n`;
const six=['a','wide','rows','light','shown','way'],S=six.map(n=>'int &'+n).join(', '),Q=six.join(', ');
const I=(name,params,body)=>`void LiquidCrystal_I2C__${name}(${S}${params?', '+params:''}) { ${body} }\n`;
// The commands are the same for both; only the way to send a byte changes.
const common=(method,send)=>[
 method('clear','',`${send(1)} delayMicroseconds(2000);`),method('home','',`${send(2)} delayMicroseconds(2000);`),
 method('setCursor','int column, int row',send('0x80 | (column + (row & 1 ? 0x40 : 0) + (row > 1 ? wide : 0))')),
 ...[['display',4],['cursor',2],['blink',1]].flatMap(([name,bit])=>[method(name,'',`shown |= ${bit}; ${send('8 | shown')}`),method('no'+name[0].toUpperCase()+name.slice(1),'',`shown &= ~${bit}; ${send('8 | shown')}`)]),
 method('scrollDisplayLeft','',send('0x18')),method('scrollDisplayRight','',send('0x1C')),
 method('leftToRight','',`way |= 2; ${send('4 | way')}`),method('rightToLeft','',`way &= ~2; ${send('4 | way')}`),
 method('autoscroll','',`way |= 1; ${send('4 | way')}`),method('noAutoscroll','',`way &= ~1; ${send('4 | way')}`),
 method('createChar','int n, uint8_t *p',`${send('0x40 | ((n & 7) << 3)')} for (int r = 0; r < 8; r++) { ${send('p[r]',1)} }`),
 method('command','int v',send('v')),
].join('');
const wired=(v,rs=0)=>`LiquidCrystal__send(${P}, ${v}, ${rs});`,byBus=(v,rs=0)=>`LiquidCrystal_I2C__put(a, light, ${v}, ${rs});`;
export const lcdLibraries={
'LiquidCrystal.h':{classes:{LiquidCrystal:{state:true,first:-1,missing:-1,extra:names.length-1,print:true}},source:`
void LiquidCrystal__four(int en, int p, int q, int r, int s, int v) {
  digitalWrite(p, v & 1); digitalWrite(q, (v >> 1) & 1); digitalWrite(r, (v >> 2) & 1); digitalWrite(s, (v >> 3) & 1);
  digitalWrite(en, LOW); delayMicroseconds(1); digitalWrite(en, HIGH); delayMicroseconds(1); digitalWrite(en, LOW); delayMicroseconds(100);
}
void LiquidCrystal__send(${R}, int v, int rs) {
  if (shown < 0) LiquidCrystal__begin(${P}, 16, 1); // the real constructor already starts the display
  digitalWrite(a, rs); if (b >= 0) digitalWrite(b, LOW);
  if (d >= 0) { digitalWrite(d, v & 1); digitalWrite(e, (v >> 1) & 1); digitalWrite(f, (v >> 2) & 1); digitalWrite(g, (v >> 3) & 1); }
  else LiquidCrystal__four(c, h, i, j, k, (v >> 4) & 15);
  LiquidCrystal__four(c, h, i, j, k, d >= 0 ? (v >> 4) & 15 : v & 15);
}
${common(L,wired)}
// The constructor takes rs, (rw), enable and four or eight data pins: here they get a place of their own.
void LiquidCrystal__begin(${R}, int columns, int lines, int size = 0) {
  if (shown < 0) {
    if (g < 0) { h = c; i = d; j = e; k = f; c = b; b = -1; d = -1; e = -1; f = -1; }
    else if (h < 0) { h = d; i = e; j = f; k = g; d = -1; e = -1; f = -1; g = -1; }
    else if (k < 0) { k = j; j = i; i = h; h = g; g = f; f = e; e = d; d = c; c = b; b = -1; }
  }
  shown = 4; way = 2; wide = columns;
  pinMode(a, OUTPUT); pinMode(c, OUTPUT); if (b >= 0) pinMode(b, OUTPUT);
  if (d >= 0) { pinMode(d, OUTPUT); pinMode(e, OUTPUT); pinMode(f, OUTPUT); pinMode(g, OUTPUT); }
  pinMode(h, OUTPUT); pinMode(i, OUTPUT); pinMode(j, OUTPUT); pinMode(k, OUTPUT);
  digitalWrite(a, LOW); digitalWrite(c, LOW); if (b >= 0) digitalWrite(b, LOW);
  delay(50);
  if (d >= 0) { for (int n = 0; n < 3; n++) { LiquidCrystal__send(${P}, 0x30, 0); delayMicroseconds(4500); } }
  else { for (int n = 0; n < 3; n++) { LiquidCrystal__four(c, h, i, j, k, 3); delayMicroseconds(4500); } LiquidCrystal__four(c, h, i, j, k, 2); }
  LiquidCrystal__send(${P}, (d >= 0 ? 0x30 : 0x20) | (lines > 1 ? 8 : 0), 0);
  LiquidCrystal__send(${P}, 8 | shown, 0);
  LiquidCrystal__clear(${P});
  LiquidCrystal__send(${P}, 4 | way, 0);
}
int LiquidCrystal__write(${R}, int v) { LiquidCrystal__send(${P}, v & 255, 1); return 1; }
int LiquidCrystal__text(${R}, const String &s) { for (int n = 0; n < s.length(); n++) LiquidCrystal__send(${P}, s.charAt(n) & 255, 1); return s.length(); }
`},
'LiquidCrystal_I2C.h':{needs:['Wire.h'],classes:{LiquidCrystal_I2C:{state:true,extra:six.length-1,print:true}},source:`
void LiquidCrystal_I2C__half(int a, int light, int v) {
  int x = ((v << 4) & 0xF0) | (light ? 8 : 0);
  Wire__beginTransmission(a); Wire__write__1(x | 4); Wire__write__1(x); Wire__endTransmission__0(); delayMicroseconds(50);
}
void LiquidCrystal_I2C__put(int a, int light, int v, int rs) {
  int low = rs | (light ? 8 : 0), x = (v & 0xF0) | low, y = ((v << 4) & 0xF0) | low;
  Wire__beginTransmission(a); Wire__write__1(x | 4); Wire__write__1(x); Wire__write__1(y | 4); Wire__write__1(y); Wire__endTransmission__0(); delayMicroseconds(50);
}
${common(I,byBus)}
void LiquidCrystal_I2C__setBacklight(${S}, int on) { light = on ? 1 : 0; Wire__beginTransmission(a); Wire__write__1(light ? 8 : 0); Wire__endTransmission__0(); }
void LiquidCrystal_I2C__backlight(${S}) { LiquidCrystal_I2C__setBacklight(${Q}, 1); }
void LiquidCrystal_I2C__noBacklight(${S}) { LiquidCrystal_I2C__setBacklight(${Q}, 0); }
void LiquidCrystal_I2C__init(${S}) {
  Wire__begin__0(); if (!wide) wide = 16;
  shown = 4; way = 2; delay(50);
  for (int n = 0; n < 3; n++) { LiquidCrystal_I2C__half(a, light, 3); delayMicroseconds(4500); }
  LiquidCrystal_I2C__half(a, light, 2);
  LiquidCrystal_I2C__put(a, light, 0x28, 0); LiquidCrystal_I2C__put(a, light, 8 | shown, 0);
  LiquidCrystal_I2C__clear(${Q}); LiquidCrystal_I2C__put(a, light, 4 | way, 0);
}
void LiquidCrystal_I2C__begin(${S}, int x = 0, int y = 0, int z = 0) { if (x) wide = x; LiquidCrystal_I2C__init(${Q}); }
int LiquidCrystal_I2C__write(${S}, int v) { LiquidCrystal_I2C__put(a, light, v & 255, 1); return 1; }
int LiquidCrystal_I2C__text(${S}, const String &s) { for (int n = 0; n < s.length(); n++) LiquidCrystal_I2C__put(a, light, s.charAt(n) & 255, 1); return s.length(); }
`},
};
