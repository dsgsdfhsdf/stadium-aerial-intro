# 홈구장 항공뷰 인트로 생성기 v8.7.8

설치 없이 `.exe` 하나로 실행하는 방송용 3D 홈구장 항공뷰 MP4 인트로 생성기입니다.

## 주요 기능
- **Google 3D Tiles & 무료 위성 모드**: CesiumJS 기반 3D 구장 항공뷰 연출
- **FM 로컬 로고팩 자동 연동**: PC에 설치된 Football Manager 로고팩(`graphics/logos`) 자동 탐지 및 한글/영문 팀명·FM ID 실시간 검색
- **BGM(MP3/WAV) 업로드 및 자동 합성**
- **WebCodecs 무결점 MP4 오프라인 렌더링** (Hybrid Fast MP4 v2)
- **GitHub 릴리즈 자동 업데이트 감지**: 앱 실행 시 새 버전이 있으면 업데이트 내역을 표시하고 다운로드 선택 가능

## 다운로드
우측 **Releases** 페이지에서 최신 `홈구장_항공뷰_인트로_생성기_v*.exe` 파일을 다운로드해 바로 실행하세요.

## 개발 및 빌드
```bash
npm install
npm start       # 개발 실행
npm run build   # 단일 포터블 Windows .exe 빌드
```
