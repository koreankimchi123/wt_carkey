# WT32-ETH01 차키 원격 제어 시스템

WT32-ETH01 보드와 MQTT를 이용해 차량 리모컨 버튼을 원격으로 제어하는 프로젝트입니다.  
서버는 Node.js/Express 기반 웹앱과 MQTT 브로커를 함께 실행하며, 사용자는 웹/PWA 화면에서 문 열기, 문 잠금, 에어컨, 충전구 명령을 보낼 수 있습니다.

> ⚠️ 본 프로젝트는 개인 차량 리모컨을 직접 개조하여 사용하는 것을 전제로 합니다. 차량, 리모컨, 배선 상태에 따라 오작동 위험이 있으므로 충분히 테스트한 뒤 사용하세요. 

---

## 요약

1. remote.zip 파일은 회로 gbr 파일입니다. 이 파일로 JCLPCB에 업로드하고 주문하셔서 회로 받으시면 됩니다.
2. 회로에 들어가는 부품은 다음과 같습니다.
- WT32-ETH01 1개
- AQY210EHA 릴레이 4개
- 2N2222 트랜지스터 1개
- DS1E-S-DC5V 릴레이 1개
- 1N4007 다이오드 1개
- 390옴 저항 4개
- 1k옴 저항 1개
- 전원 공급용 USB 모듈 1개
- 르노 SM3 자동차 키 회로(차키를 아예 뜯어야 하므로 예비키 사용 추천)
3. WT32-ETH01에 코딩할 아두이노 코드는 wt32_carkey/wt32_carkey.ino 파일에 있습니다.
- ETH01에 코드를 입히는 방법은 GPT에게 "WT32-ETH01에 코드 코딩하는 방법 알려줘" 등으로 물어보시면 됩니다.
- const char* MQTT_SERVER = "서버 주소"; 는 직접 변경하셔야 합니다.
- const int   MQTT_PORT   = "연 서버 포트 입력";도 직접 변경하셔야 합니다.
4. 웹 통신을 위한 서버 파일은 serverfile 폴더에 있습니다. 
- 서버는 nodeJS 기반입니다.
- 서버는 24시간 가동되어야 하며, 미니PC를 추천드립니다.
- 서버 작동을 위한 포트 3000번(변경 가능), 1883번 포트는 공유기에서 열려있어야 합니다.
- nodeJS 서버 여는 방법은 GPT로 물어보세요
5. 회로 배선에 대한 설명
- rmt_pwr 은 자동차 키에서 3v 건전지 들어가는 부분의 + - 부분에 맞게 납땜하시면 됩니다.
- rmt_btn는 자동차 키의 버튼 양단과 납땜하면 되는데, 극 상관 없이 아래와 같이 연결하면 됩니다.
- 1,2번: 잠금해제 버튼
- 3,4번: 잠금 버튼
- 5,6번: 에어컨 버튼
- 7,8번: 충전구 버튼
---

## 주요 기능

- 웹 기반 차키 제어 화면 제공
- PWA 지원으로 모바일 홈 화면에 앱처럼 설치 가능
- WT32-ETH01과 유선 LAN으로 MQTT 통신
- 지원 명령
  - 문 열기
  - 문 잠금
  - 에어컨 버튼 누르기
  - 주유구 버튼 누르기
- 에어컨 지속 모드
  - 선택한 시간 동안 5분마다 에어컨 명령 재전송
- 3시간마다 더미 패킷 전송

---

## 프로젝트 구조

```text
.
├── serverfile/
│   ├── package.json
│   ├── package-lock.json
│   ├── server.js
│   └── public/
│       ├── index.html
│       ├── manifest.json
│       ├── sw.js
│       └── icon.svg
│
├── wt32_carkey/
│   └── wt32_carkey.ino
│
├── remote.kicad_pro
├── remote.kicad_sch
└── remote.zip
```

| 경로 | 설명 |
|---|---|
| `serverfile/server.js` | Express 웹 서버, MQTT 브로커, 인증 API, 명령 전송 API |
| `serverfile/public/index.html` | 모바일/브라우저용 차키 제어 UI |
| `serverfile/public/manifest.json` | PWA 앱 설정 |
| `serverfile/public/sw.js` | 서비스 워커 및 정적 파일 캐시 |
| `wt32_carkey/wt32_carkey.ino` | WT32-ETH01 펌웨어 |
| `remote.kicad_pro`, `remote.kicad_sch` | KiCad 회로 프로젝트 파일 |
| `remote.zip` | 회로/관련 파일 압축본 |

---

## 동작 구조

```text
사용자 브라우저/PWA
        │
        │ HTTP API
        ▼
Node.js 서버
- Express 웹 서버
- 로그인/토큰 인증
- 내장 MQTT 브로커
        │
        │ MQTT: carkey/command
        ▼
WT32-ETH01
        │
        │ GPIO 출력
        ▼
차량 리모컨 버튼 회로
```

WT32-ETH01은 `carkey/command` 토픽을 구독하고, 서버는 사용자의 웹 명령을 MQTT 메시지로 변환해 보냅니다. WT32-ETH01은 명령을 받으면 지정된 GPIO 핀을 제어하여 리모컨 버튼을 누르는 방식으로 동작합니다.

---

## 준비물

### 하드웨어

- WT32-ETH01 보드
- 차량 리모컨
- 버튼 신호를 제어하기 위한 릴레이, 포토커플러, MOSFET 또는 트랜지스터 회로
- 3.3V/5V 전원 구성
- 유선 LAN 연결
- 서버로 사용할 PC, 미니 PC, NAS, VPS, 라즈베리파이 등

### 소프트웨어

- Node.js 18 이상 권장
- npm
- Arduino IDE 또는 PlatformIO
- ESP32 Arduino Core
- Arduino 라이브러리
  - `PubSubClient`
  - `ETH`
  - `WiFi`

---

## 서버 설치 및 실행

### 1. 서버 폴더로 이동

```bash
cd serverfile
```

### 2. 패키지 설치

```bash
npm install
```

### 3. `.env` 파일 생성

`serverfile` 폴더 안에 `.env` 파일을 생성합니다.

```env
HTTP_PORT=3000
MQTT_PORT=1883
PASSWORD=원하는_로그인_비밀번호
SESSION_TIMEOUT=30
AUTH_SECRET=아주_긴_랜덤_문자열로_변경하세요
REMEMBER_DAYS=30
```

| 항목 | 설명 | 기본값 |
|---|---|---|
| `HTTP_PORT` | 웹 서버 포트 | `3000` |
| `MQTT_PORT` | MQTT 브로커 포트 | `1883` |
| `PASSWORD` | 웹 로그인 비밀번호 | `carkey12345` |
| `SESSION_TIMEOUT` | 기억하기 OFF 상태의 로그인 유지 시간, 분 단위 | `30` |
| `AUTH_SECRET` | 토큰 서명용 비밀키 | `CHANGE_ME_TO_LONG_RANDOM_SECRET` |
| `REMEMBER_DAYS` | 기억하기 ON 상태의 로그인 유지 기간, 일 단위 | `30` |

> `PASSWORD`와 `AUTH_SECRET`은 반드시 변경하세요.

### 4. 서버 실행

```bash
npm start
```

정상 실행 시 다음과 비슷한 로그가 출력됩니다.

```text
✅ MQTT 브로커 시작: 포트 1883
✅ 서버 MQTT 클라이언트 연결됨
✅ HTTP 서버 시작: http://localhost:3000
✅ MQTT 포트: 1883
```

브라우저에서 아래 주소로 접속합니다.

```text
http://서버IP:3000
```

예시:

```text
http://192.168.0.10:3000
```

---

## WT32-ETH01 펌웨어 설정

펌웨어 파일:

```text
wt32_carkey/wt32_carkey.ino
```

아래 부분을 자신의 서버 환경에 맞게 수정합니다.

```cpp
const char* MQTT_SERVER = "192.168.0.10";
const int   MQTT_PORT   = 1883;
```

현재 배포본에는 예시 입력 문구가 들어가 있으므로, 업로드 전 반드시 실제 값으로 수정해야 합니다.

```cpp
const char* MQTT_SERVER = "자신의 서버 IP 입력";
const int   MQTT_PORT   = "연 서버 포트 입력";
```

위 상태 그대로는 `MQTT_PORT`가 문자열로 되어 있어 컴파일 오류가 발생할 수 있습니다. 반드시 숫자로 바꿔주세요.

---

## MQTT 토픽

| 토픽 | 방향 | 설명 |
|---|---|---|
| `carkey/command` | 서버 → WT32 | 차키 명령 전송 |
| `carkey/status` | WT32 → 서버 | `online`, `offline` 상태 전송 |
| `carkey/ack` | WT32 → 서버 | 명령 처리 결과 전송 |
| `carkey/dummy` | WT32 → 서버 | 3시간 주기 더미 패킷 |

지원 명령은 다음과 같습니다.

```text
unlock
lock
aircon
fuel
```

서버 코드에는 `poweron`, `poweroff`, `forceoff`, `clearbonds`도 유효 명령 목록에 들어 있지만, 현재 WT32 펌웨어에서는 해당 명령을 처리하는 분기가 구현되어 있지 않습니다. 필요하다면 펌웨어의 `mqttCallback()` 함수에 동작을 추가해야 합니다.

---

## API 엔드포인트

모든 제어 API는 로그인 후 받은 토큰이 필요합니다.

### 로그인

```http
POST /api/login
```

요청 예시:

```json
{
  "password": "비밀번호",
  "remember": true
}
```

응답 예시:

```json
{
  "token": "...",
  "expiresAt": 1760000000000
}
```

### 로그아웃

```http
POST /api/logout
```

### 디바이스 상태 확인

```http
GET /api/status
```

응답 예시:

```json
{
  "connected": true
}
```

### 명령 전송

```http
POST /api/command
```

요청 예시:

```json
{
  "action": "unlock"
}
```

인증 헤더 예시:

```http
Authorization: Bearer 발급받은_토큰
```

---

## PWA 설치

웹페이지에 접속한 뒤 브라우저의 설치 버튼 또는 화면의 `앱 설치` 버튼을 통해 모바일 홈 화면에 추가할 수 있습니다.

PWA 관련 파일은 다음과 같습니다.

```text
serverfile/public/manifest.json
serverfile/public/sw.js
serverfile/public/icon.svg
```

주의할 점:

- API 요청은 서비스 워커에서 캐시하지 않습니다.
- 정적 파일은 캐시 우선으로 동작합니다.
- 파일을 수정했는데 화면이 바뀌지 않으면 브라우저 캐시 또는 PWA 캐시를 삭제하세요.

---

## 배포 시 권장 사항

### 1. 서버를 공개망에 직접 노출하지 않기

차량 제어 기능이 포함되어 있으므로, 가능하면 다음 방식 중 하나로 제한하는 것을 권장합니다.

- 집 내부망에서만 접속
- VPN 사용
- Tailscale, ZeroTier 등 사설 네트워크 사용
- 리버스 프록시에서 IP 제한
- HTTPS 적용

### 2. 강한 인증 정보 사용

`.env`에서 반드시 변경하세요.

```env
PASSWORD=긴_비밀번호
AUTH_SECRET=충분히_긴_랜덤_문자열
```

`AUTH_SECRET` 예시 생성 명령:

```bash
openssl rand -hex 32
```

### 3. 서버 장기 실행

리눅스 서버에서는 `pm2` 같은 프로세스 매니저 사용을 권장합니다.

```bash
npm install -g pm2
pm2 start server.js --name carkey-server
pm2 save
pm2 startup
```

---

## 문제 해결

### 웹에서는 디바이스 오프라인으로 표시됨

확인할 것:

1. WT32-ETH01에 LAN 케이블이 연결되어 있는지 확인
2. 시리얼 모니터에서 IP가 정상 출력되는지 확인
3. 펌웨어의 `MQTT_SERVER`, `MQTT_PORT`가 서버와 일치하는지 확인
4. 서버의 MQTT 포트가 방화벽에서 열려 있는지 확인
5. 서버 로그에 `WT32-ETH01 온라인` 메시지가 출력되는지 확인

### Arduino 업로드가 안 됨

WT32-ETH01은 업로드 모드 진입이 필요할 수 있습니다.

일반적인 확인 사항:

- USB-UART 어댑터 연결 확인
- TX/RX 교차 연결 확인
- 3.3V 전원 사용 여부 확인
- GND 공통 연결 확인
- 업로드 시 GPIO0을 GND로 연결한 뒤 리셋
- 업로드 후 GPIO0-GND 연결 해제 후 재부팅

### 버튼이 반대로 동작하거나 계속 눌린 상태가 됨

회로가 Active HIGH인지 Active LOW인지 확인해야 합니다.

현재 펌웨어는 `HIGH = 버튼 누름`, `LOW = 버튼 뗌` 기준입니다. 실제 회로가 반대라면 `pressButton()` 함수의 HIGH/LOW를 서로 바꾸세요.

### 에어컨 지속 모드가 중간에 멈춤

에어컨 지속 모드는 브라우저 타이머를 이용합니다. 휴대폰에서 화면을 끄거나 앱이 백그라운드로 오래 들어가면 OS가 타이머를 지연하거나 중지할 수 있습니다.

가능하면 에어컨 지속 모드 사용 중에는 화면을 켜둔 상태로 유지하세요.

---

## 개발 메모

### 서버 실행 스크립트

```json
{
  "scripts": {
    "start": "node server.js"
  }
}
```

### 주요 의존성

| 패키지 | 용도 |
|---|---|
| `express` | 웹 서버 및 API |
| `aedes` | MQTT 브로커 |
| `mqtt` | 서버 내부 MQTT 클라이언트 |
| `dotenv` | `.env` 설정 로드 |

---

## 라이선스

`package.json` 기준 라이선스는 `ISC`입니다.

---

## 주의 사항

이 프로젝트는 차량의 리모컨 신호를 직접 제어하는 구조입니다. 오작동, 배터리 방전, 통신 장애, 보안 사고 등이 발생할 수 있으므로 실제 차량에 적용하기 전 반드시 별도 환경에서 충분히 테스트하세요.
