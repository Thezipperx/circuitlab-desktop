// Adafruit_SSD1306 with the drawings of Adafruit_GFX, written in the sketch language: it keeps the picture in memory and
// display() sends it through Wire, so on the oscilloscope it is the bus of the real one. One display for each program.
import {glyphOf} from './character-lcd.mjs';
const names='wide high reset address x y large ink paper wrap'.split(' '),S=names.map(n=>'int &'+n).join(', '),Q=names.join(', ');
const M=(type,name,params,body)=>`${type} Adafruit_SSD1306__${name}(${S}${params?', '+params:''}) { ${body} }\n`,call=(name,...args)=>`Adafruit_SSD1306__${name}(${[Q,...args].join(', ')});`;
const font=Array.from({length:96},(_,k)=>glyphOf(k+32)).flat();
export const oledLibraries={
// The drawings come with the display: these headers only have to exist.
'Adafruit_GFX.h':{classes:{},source:''},
'Adafruit_SSD1306.h':{needs:['Wire.h'],classes:{Adafruit_SSD1306:{state:true,first:128,extra:names.length-1,print:true}},constants:{SSD1306_SWITCHCAPVCC:2,SSD1306_EXTERNALVCC:1,SSD1306_WHITE:1,SSD1306_BLACK:0,SSD1306_INVERSE:2,WHITE:1,BLACK:0,INVERSE:2},source:`
uint8_t Adafruit_SSD1306__buffer[1024];
const uint8_t Adafruit_SSD1306__font[${font.length}] = { ${font.join(', ')} };
void Adafruit_SSD1306__one(int a, int v) { Wire__beginTransmission(a); Wire__write__1(0); Wire__write__1(v); Wire__endTransmission__0(); }
${M('void','ssd1306_command','int v','Adafruit_SSD1306__one(address, v);')}
${M('void','clearDisplay','','for (int n = 0; n < 1024; n++) Adafruit_SSD1306__buffer[n] = 0;')}
${M('void','fillScreen','int color','for (int n = 0; n < 1024; n++) Adafruit_SSD1306__buffer[n] = color == 2 ? ~Adafruit_SSD1306__buffer[n] : color ? 255 : 0;')}
bool Adafruit_SSD1306__begin(${S}, int supply = 2, int where = 0, bool resets = true, bool starts = true) {
  if (!high) high = 32;
  address = where ? where : (high == 32 ? 0x3C : 0x3D); large = 1; ink = 1; paper = 1; wrap = 1; x = 0; y = 0;
  if (starts) Wire__begin__0();
  if (reset >= 0 && resets) { pinMode(reset, OUTPUT); digitalWrite(reset, HIGH); delay(1); digitalWrite(reset, LOW); delay(10); digitalWrite(reset, HIGH); }
  float before = Wire__half; Wire__half = 1.25e-6;
  Wire__beginTransmission(address); int r = Wire__endTransmission__0();
  int list[25] = { 0xAE, 0xD5, 0x80, 0xA8, high - 1, 0xD3, 0, 0x40, 0x8D, supply == 2 ? 0x14 : 0x10, 0x20, 0, 0xA1, 0xC8, 0xDA, high == 32 ? 2 : 0x12, 0x81, high == 32 ? 0x8F : 0xCF, 0xD9, 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0x2E };
  Wire__beginTransmission(address); Wire__write__1(0); for (int n = 0; n < 25; n++) Wire__write__1(list[n]); Wire__endTransmission__0();
  Adafruit_SSD1306__one(address, 0xAF); Wire__half = before; ${call('clearDisplay')}
  return true;
}
void Adafruit_SSD1306__display(${S}) {
  float before = Wire__half; Wire__half = 1.25e-6;
  Wire__beginTransmission(address); Wire__write__1(0); Wire__write__1(0x22); Wire__write__1(0); Wire__write__1(0xFF); Wire__write__1(0x21); Wire__write__1(0); Wire__write__1(wide - 1); Wire__endTransmission__0();
  int total = wide * high / 8; Wire__beginTransmission(address); Wire__write__1(0x40);
  for (int n = 0; n < total; n++) {
    if (Wire__sent >= __WIRE) { Wire__endTransmission__0(); Wire__beginTransmission(address); Wire__write__1(0x40); }
    Wire__write__1(Adafruit_SSD1306__buffer[n]);
  }
  Wire__endTransmission__0(); Wire__half = before;
}
void Adafruit_SSD1306__dot(int wide, int high, int px, int py, int color) {
  if (px < 0 || py < 0 || px >= wide || py >= high) return;
  int n = px + (py >> 3) * wide, m = 1 << (py & 7);
  if (color == 2) Adafruit_SSD1306__buffer[n] ^= m; else if (color) Adafruit_SSD1306__buffer[n] |= m; else Adafruit_SSD1306__buffer[n] &= ~m;
}
void Adafruit_SSD1306__area(int wide, int high, int px, int py, int w, int h, int color) {
  int x2 = min(wide, px + w), y2 = min(high, py + h); px = max(px, 0); py = max(py, 0);
  while (py < y2) {
    int up = min(8 - (py & 7), y2 - py), m = ((1 << up) - 1) << (py & 7), row = (py >> 3) * wide;
    for (int n = row + px; n < row + x2; n++) if (color == 2) Adafruit_SSD1306__buffer[n] ^= m; else if (color) Adafruit_SSD1306__buffer[n] |= m; else Adafruit_SSD1306__buffer[n] &= ~m;
    py += up;
  }
}
${M('void','drawPixel','int px, int py, int color','Adafruit_SSD1306__dot(wide, high, px, py, color);')}
${M('bool','getPixel','int px, int py','if (px < 0 || py < 0 || px >= wide || py >= high) return false; return Adafruit_SSD1306__buffer[px + (py >> 3) * wide] >> (py & 7) & 1;')}
${M('void','fillRect','int px, int py, int w, int h, int color','Adafruit_SSD1306__area(wide, high, px, py, w, h, color);')}
${M('void','drawFastHLine','int px, int py, int w, int color','Adafruit_SSD1306__area(wide, high, px, py, w, 1, color);')}
${M('void','drawFastVLine','int px, int py, int h, int color','Adafruit_SSD1306__area(wide, high, px, py, 1, h, color);')}
${M('void','drawRect','int px, int py, int w, int h, int color','Adafruit_SSD1306__area(wide, high, px, py, w, 1, color); Adafruit_SSD1306__area(wide, high, px, py + h - 1, w, 1, color); Adafruit_SSD1306__area(wide, high, px, py + 1, 1, h - 2, color); Adafruit_SSD1306__area(wide, high, px + w - 1, py + 1, 1, h - 2, color);')}
void Adafruit_SSD1306__drawLine(${S}, int x0, int y0, int x1, int y1, int color) {
  int dx = abs(x1 - x0), dy = -abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, e = dx + dy;
  while (true) {
    Adafruit_SSD1306__dot(wide, high, x0, y0, color);
    if (x0 == x1 && y0 == y1) return;
    int d = 2 * e; if (d >= dy) { e += dy; x0 += sx; } if (d <= dx) { e += dx; y0 += sy; }
  }
}
${M('void','drawTriangle','int x0, int y0, int x1, int y1, int x2, int y2, int color',call('drawLine','x0','y0','x1','y1','color')+call('drawLine','x1','y1','x2','y2','color')+call('drawLine','x2','y2','x0','y0','color'))}
void Adafruit_SSD1306__drawCircle(${S}, int cx, int cy, int r, int color) {
  int px = 0, py = r, e = 1 - r;
  while (px <= py) {
    for (int n = 0; n < 4; n++) {
      int sx = n & 1 ? -1 : 1, sy = n & 2 ? -1 : 1;
      if ((px || sx > 0) && (py || sy > 0)) Adafruit_SSD1306__dot(wide, high, cx + sx * px, cy + sy * py, color);
      if (px != py && (py || sx > 0) && (px || sy > 0)) Adafruit_SSD1306__dot(wide, high, cx + sx * py, cy + sy * px, color);
    }
    px++; if (e < 0) e += 2 * px + 1; else { py--; e += 2 * (px - py) + 1; }
  }
}
${M('void','fillCircle','int cx, int cy, int r, int color','for (int d = -r; d <= r; d++) { int s = 0; while ((s + 1) * (s + 1) + d * d <= r * r + r) s++; Adafruit_SSD1306__area(wide, high, cx - s, cy + d, 2 * s + 1, 1, color); }')}
${M('void','drawBitmap','int px, int py, const uint8_t *map, int w, int h, int color','int row = (w + 7) / 8; for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) if (map[j * row + i / 8] & (128 >> (i & 7))) Adafruit_SSD1306__dot(wide, high, px + i, py + j, color);')}
${M('void','setCursor','int px, int py','x = px; y = py;')}
${M('void','setTextSize','int n','large = n > 0 ? n : 1;')}
${M('void','setTextColor__11','int color','ink = color; paper = color;')}
${M('void','setTextColor__12','int color, int back','ink = color; paper = back;')}
${M('void','setTextWrap','bool on','wrap = on;')}
${M('void','cp437','bool on','')}
${M('int','getCursorX','','return x;')}
${M('int','getCursorY','','return y;')}
${M('int','width','','return wide;')}
${M('int','height','','return high;')}
${M('void','invertDisplay','bool on','Adafruit_SSD1306__one(address, on ? 0xA7 : 0xA6);')}
${M('void','dim','bool on','Adafruit_SSD1306__one(address, 0x81); Adafruit_SSD1306__one(address, on ? 0 : 0xCF);')}
void Adafruit_SSD1306__letter(${S}, int v) {
  if (v == 10) { x = 0; y += 8 * large; return; }
  if (v == 13) return;
  if (wrap && x + 6 * large > wide) { x = 0; y += 8 * large; }
  for (int i = 0; i < 6; i++) {
    int column = i < 5 && v >= 32 && v < 128 ? Adafruit_SSD1306__font[(v - 32) * 5 + i] : 0;
    for (int j = 0; j < 8; j++) {
      if (column >> j & 1) { if (large == 1) Adafruit_SSD1306__dot(wide, high, x + i, y + j, ink); else Adafruit_SSD1306__area(wide, high, x + i * large, y + j * large, large, large, ink); }
      else if (paper != ink) Adafruit_SSD1306__area(wide, high, x + i * large, y + j * large, large, large, paper);
    }
  }
  x += 6 * large;
}
${M('int','write','int v',call('letter','v & 255')+' return 1;')}
${M('int','text','const String &s','for (int n = 0; n < s.length(); n++) '+call('letter','s.charAt(n) & 255')+' return s.length();')}
${M('int','line','const String &s','int n = '+call('text','s')+' '+call('letter','10')+' return n + 1;')}
`},
};
