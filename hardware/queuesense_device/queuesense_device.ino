// QueueSense packaging device
// ESP32 + SSD1306 OLED (I2C) + 4x4 matrix keypad
//
// The packaging team types the 4-digit tail of the bill number
// (for example 0007 for QS-20261206-0007) and presses '#'.
// The device builds the full bill number from NTP date (IST) and calls
// POST /api/device-ready, which marks the order READY on the customer's
// live tracking page.
//
//   '#'  submit      '*'  delete last digit      'D'  clear entry
//
// Arduino IDE setup:
//   1. Boards Manager URL (Preferences):
//      https://espressif.github.io/arduino-esp32/package_esp32_index.json
//      then install "esp32 by Espressif Systems" in Boards Manager.
//   2. Board: "DOIT ESP32 DEVKIT V1" (typical 30-pin devkit).
//   3. Library Manager: install "Keypad", "Adafruit SSD1306", "Adafruit GFX".
//   4. Fill in WIFI_SSID, WIFI_PASS, DEVICE_KEY below, then Upload.

#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Keypad.h>
#include <time.h>

// ================= EDIT THESE 4 VALUES =================
const char* WIFI_SSID  = "Nothing";     // same WiFi as the PC running QueueSense
const char* WIFI_PASS  = "12345678"; // must be a WiFi WITH internet (NTP needed)
const char* SERVER_URL = "https://queue-sense-eight.vercel.app/api/device-ready"; // your PC's LAN IP
const char* DEVICE_KEY = "9cf289ee6dc78368f4cb35c9fcacce68c03acb462d36076bef6b9e5d9fe3f796"; // the DEVICE_API_KEY value from .env.local
// =======================================================

#define OLED_ADDR 0x3C   // try 0x3D if the screen stays blank
Adafruit_SSD1306 display(128, 64, &Wire, -1);

// 4x3 keypad? change COLS to 3 and delete the 'A','B','C','D' column below
const byte ROWS = 4;
const byte COLS = 4;
char keys[ROWS][COLS] = {
  {'1','2','3','A'},
  {'4','5','6','B'},
  {'7','8','9','C'},
  {'*','0','#','D'}
};
byte rowPins[ROWS] = {13, 14, 16, 17};  // keypad R1..R4
byte colPins[COLS] = {18, 19, 25, 26};  // keypad C1..C4
Keypad keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);

String entry = "";
bool timeReady = false;

void show(const String& big, const String& small) {
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(2);
  display.setCursor(0, 8);
  display.print(big);
  display.setTextSize(1);
  display.setCursor(0, 44);
  display.print(small);
  display.display();
}

void connectWifi() {
  show("WiFi...", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(300);
    Serial.print('.');
  }
  Serial.println();
  Serial.print("WiFi connected, IP: ");
  Serial.println(WiFi.localIP());
  show("WiFi OK", WiFi.localIP().toString());
  delay(1200);
}

void syncTime() {
  show("Time sync", "NTP...");
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  setenv("TZ", "IST-5:30", 1);  // bill numbers use the Asia/Kolkata date
  tzset();

  for (int i = 0; i < 40 && time(nullptr) < 1700000000; i++) {
    delay(500);
  }
  timeReady = time(nullptr) > 1700000000;
  Serial.println(timeReady ? "NTP time synced" : "NTP FAILED");
}

String istDate() {
  time_t t = time(nullptr);
  struct tm lt;
  localtime_r(&t, &lt);
  char buf[9];
  snprintf(buf, sizeof(buf), "%04d%02d%02d", lt.tm_year + 1900, lt.tm_mon + 1, lt.tm_mday);
  return String(buf);
}

void drawEntry() {
  String padded = entry;
  while (padded.length() < 4) padded += "_";
  show("Bill no:", "QS-" + istDate() + "-" + padded + "   #=OK");
}

void submit() {
  if (!timeReady) {
    show("NO TIME", "Check WiFi has internet, then press #");
    delay(3000);
    return;
  }
  if (entry.length() == 0) {
    show("Enter bill", "Type the 4 digits after QS-YYYYMMDD-");
    delay(2500);
    return;
  }

  String tail = entry;
  while (tail.length() < 4) tail = "0" + tail;
  String bill = "QS-" + istDate() + "-" + tail;

  show("Checking...", bill);
  Serial.println("POST " + bill);

  HTTPClient http;
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(10000);
  String body = "{\"deviceKey\":\"" + String(DEVICE_KEY) + "\",\"billNumber\":\"" + bill + "\"}";
  int code = http.POST(body);
  String response = http.getString();
  http.end();
  Serial.println("HTTP " + String(code) + " " + response);

  if (code == 200) {
    show("READY!", bill);
    Serial.println("Order marked READY");
  } else if (code == 401) {
    show("KEY ERROR", "DEVICE_KEY does not match the server");
  } else if (code == 404) {
    show("NOT FOUND", bill + " no such order today");
  } else if (code == 409) {
    show("WRONG STAGE", "Order is not PREPARING yet");
  } else if (code < 0) {
    show("NO SERVER", "Check PC IP + firewall, press # again");
  } else {
    show("ERROR " + String(code), response.substring(0, 40));
  }
  delay(3500);
}

void setup() {
  Serial.begin(115200);
  Wire.begin(21, 22);  // OLED SDA=21, SCL=22 (ESP32 defaults)

  if (!display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    Serial.println("OLED not found at 0x3C/0x3D - check wiring");
    for (;;) delay(100);
  }

  connectWifi();
  syncTime();
  drawEntry();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    connectWifi();
    drawEntry();
    return;
  }

  char key = keypad.getKey();
  if (!key) return;

  if (key >= '0' && key <= '9' && entry.length() < 6) {
    entry += key;
    drawEntry();
  } else if (key == '*' && entry.length() > 0) {
    entry.remove(entry.length() - 1);
    drawEntry();
  } else if (key == 'D') {
    entry = "";
    drawEntry();
  } else if (key == '#') {
    submit();
    entry = "";
    drawEntry();
  }
}
