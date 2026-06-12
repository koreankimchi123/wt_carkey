/*
 * WT32-ETH01 차키 원격 제어 (저전력: WiFi/BT OFF + 동적(수동) 클럭 스케일링)
 *
 * 적용 내용:
 * 1) WiFi/BT 완전 OFF (LAN만 사용)
 * 2) 동적 클럭(수동 DFS): 평소 80MHz, 명령 처리/재연결 동안만 240MHz 부스트
 * 3) 3시간마다 서버로 더미 패킷 전송
 *
 * 핀 연결:
 * - GPIO 17: 문 열기 버튼
 * - GPIO 33: 문 잠금 버튼
 * - GPIO 14: 에어컨 버튼 (3초 이상)
 * - GPIO 4:  주유구 버튼
 * - GPIO 32: 리모컨 전원 스위치 (HIGH = ON)
 *
 * 동작 순서:
 * 1. 전원 ON (GPIO 32 HIGH)
 * 2. 버튼 누르기
 * 3. 버튼 떼기
 * 4. 전원 OFF (문 열기 제외)
 */

#include <ETH.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include "esp_bt.h"

// ===== 설정 =====
const char* MQTT_SERVER = "자신의 서버 IP 입력";
const int   MQTT_PORT   = "연 서버 포트 입력";

// 핀 정의
#define PIN_UNLOCK 17  // 문 열기
#define PIN_LOCK   33  // 문 잠금
#define PIN_AIRCON 14  // 에어컨
#define PIN_FUEL   4   // 주유구
#define PIN_POWER  32  // 리모컨 전원

// 버튼 누르는 시간 (ms)
#define PRESS_TIME_NORMAL 500   // 일반 버튼
#define PRESS_TIME_AIRCON 3500  // 에어컨 (3.5초)

// ===== 더미 패킷 / Keepalive =====
// 3시간마다 서버로 더미 패킷 전송
#define DUMMY_INTERVAL_MS (3UL * 60UL * 60UL * 1000UL)
unsigned long lastDummySent = 0;

// ===== 전역 변수 =====
WiFiClient ethClient;
PubSubClient mqtt(ethClient);

bool ethConnected = false;
bool powerKeepOn  = false;  // 문 열기 후 전원 유지 플래그

// ===== 저전력: 수동 DFS =====
static inline void cpuIdleLow()  { setCpuFrequencyMhz(80);  }   // 평소
static inline void cpuBoostHigh(){ setCpuFrequencyMhz(240); }   // 순간 부스트

static inline void disableWifiBt() {
  // LAN(ETH)만 사용할 것이므로 WiFi/BT 완전 OFF
  WiFi.mode(WIFI_OFF);
  btStop();
}

// ETH 이벤트 핸들러
void WiFiEvent(WiFiEvent_t event) {
  switch (event) {
    case ARDUINO_EVENT_ETH_START:
      Serial.println("ETH 시작");
      ETH.setHostname("wt32-carkey");
      break;

    case ARDUINO_EVENT_ETH_CONNECTED:
      Serial.println("ETH 연결됨");
      break;

    case ARDUINO_EVENT_ETH_GOT_IP:
      Serial.print("ETH IP: ");
      Serial.println(ETH.localIP());
      ethConnected = true;
      break;

    case ARDUINO_EVENT_ETH_DISCONNECTED:
      Serial.println("ETH 연결 해제");
      ethConnected = false;
      break;

    default:
      break;
  }
}

// ===== 버튼 동작 함수들 =====
void powerOn() {
  digitalWrite(PIN_POWER, HIGH);
  delay(100);  // 전원 안정화 대기
  Serial.println("전원 ON");
}

void powerOff() {
  if (!powerKeepOn) {
    digitalWrite(PIN_POWER, LOW);
    Serial.println("전원 OFF");
  } else {
    Serial.println("전원 유지 (unlock 상태)");
  }
}

void pressButton(int pin, int duration) {
  // Active LOW라고 써있는데 기존 코드가 HIGH=눌림 이라서 그대로 유지합니다.
  // 실제 하드웨어가 LOW=눌림이면 아래 두 줄을 서로 바꾸세요.
  digitalWrite(pin, HIGH);  // 버튼 누름
  delay(duration);
  digitalWrite(pin, LOW);   // 버튼 뗌
}

// 문 열기 - 전원 유지
void executeUnlock() {
  Serial.println(">> 문 열기 실행");

  powerOn();
  pressButton(PIN_UNLOCK, PRESS_TIME_NORMAL);

  powerKeepOn = true; // 잠금 누를 때까지 유지

  mqtt.publish("carkey/ack", "unlock:ok");
  Serial.println(">> 문 열기 완료 (전원 유지)");
}

// 문 잠금 - 전원 차단
void executeLock() {
  Serial.println(">> 문 잠금 실행");

  if (!powerKeepOn) {
    powerOn();
  }

  pressButton(PIN_LOCK, PRESS_TIME_NORMAL);

  powerKeepOn = false;
  powerOff();

  mqtt.publish("carkey/ack", "lock:ok");
  Serial.println(">> 문 잠금 완료 (전원 OFF)");
}

// 에어컨 - 3초 이상 누르기
void executeAircon() {
  Serial.println(">> 에어컨 실행 (3.5초)");

  powerOn();
  pressButton(PIN_AIRCON, PRESS_TIME_AIRCON);
  powerOff();

  mqtt.publish("carkey/ack", "aircon:ok");
  Serial.println(">> 에어컨 완료");
}

// 주유구
void executeFuel() {
  Serial.println(">> 주유구 실행");

  powerOn();
  pressButton(PIN_FUEL, PRESS_TIME_NORMAL);
  powerOff();

  mqtt.publish("carkey/ack", "fuel:ok");
  Serial.println(">> 주유구 완료");
}

// ===== 3시간마다 더미 패킷 전송 =====
void sendDummyPacket() {
  if (!mqtt.connected()) return;

  cpuBoostHigh();

  String payload = "dummy:";
  payload += String(millis());

  mqtt.publish("carkey/dummy", payload.c_str(), false);

  Serial.print("더미 패킷 전송: ");
  Serial.println(payload);

  cpuIdleLow();
}

// MQTT 메시지 수신 콜백
void mqttCallback(char* topic, byte* payload, unsigned int length) {
  cpuBoostHigh(); // 명령 처리 동안만 부스트

  String message;
  message.reserve(length);
  for (unsigned int i = 0; i < length; i++) {
    message += (char)payload[i];
  }

  Serial.print("명령 수신: ");
  Serial.println(message);

  if (message == "unlock") {
    executeUnlock();
  } else if (message == "lock") {
    executeLock();
  } else if (message == "aircon") {
    executeAircon();
  } else if (message == "fuel") {
    executeFuel();
  }

  cpuIdleLow(); // 처리 끝나면 저클럭 복귀
}

// MQTT 재연결
void reconnectMQTT() {
  cpuBoostHigh(); // 재연결 동안 부스트

  while (!mqtt.connected()) {
    Serial.print("MQTT 연결 중...");

    // 클라이언트 ID, Last Will 설정
    if (mqtt.connect("wt32-carkey", NULL, NULL, "carkey/status", 1, true, "offline")) {
      Serial.println("연결됨!");

      mqtt.publish("carkey/status", "online", true);
      mqtt.subscribe("carkey/command");

      // MQTT 재연결 직후 기준으로 더미 패킷 타이머 초기화
      lastDummySent = millis();

      break;
    } else {
      Serial.print("실패, rc=");
      Serial.print(mqtt.state());
      Serial.println(" 5초 후 재시도...");
      delay(5000);
    }
  }

  cpuIdleLow(); // 끝나면 저클럭 복귀
}

void setup() {
  Serial.begin(115200);
  Serial.println("\n=== WT32-ETH01 차키 컨트롤러 (저전력) ===");

  // 기본 클럭을 80MHz로 시작
  cpuIdleLow();

  // WiFi/BT OFF (ETH만 사용)
  disableWifiBt();

  // 핀 설정
  pinMode(PIN_UNLOCK, OUTPUT);
  pinMode(PIN_LOCK, OUTPUT);
  pinMode(PIN_AIRCON, OUTPUT);
  pinMode(PIN_FUEL, OUTPUT);
  pinMode(PIN_POWER, OUTPUT);

  // 초기 상태: 버튼 모두 LOW (눌리지 않음)
  digitalWrite(PIN_UNLOCK, LOW);
  digitalWrite(PIN_LOCK, LOW);
  digitalWrite(PIN_AIRCON, LOW);
  digitalWrite(PIN_FUEL, LOW);
  digitalWrite(PIN_POWER, LOW);

  // 이더넷 초기화
  WiFi.onEvent(WiFiEvent);
  ETH.begin();

  // MQTT 설정
  mqtt.setServer(MQTT_SERVER, MQTT_PORT);
  mqtt.setCallback(mqttCallback);

  Serial.println("초기화 완료");
}

void loop() {
  if (ethConnected) {
    if (!mqtt.connected()) {
      reconnectMQTT();
    }

    mqtt.loop();

    // 3시간마다 더미 패킷 전송
    unsigned long now = millis();
    if (mqtt.connected() && now - lastDummySent >= DUMMY_INTERVAL_MS) {
      lastDummySent = now;
      sendDummyPacket();
    }
  }

  delay(10);
}