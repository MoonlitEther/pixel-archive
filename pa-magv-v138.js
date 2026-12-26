/* PIXEL ARCHIVE — 자료실 잡지 뷰어 v1.38 (pa-magv-v138.js)
   v1.37의 index.html 인라인 뷰어를 이 모듈로 옮기고, 아래 6종 기능을 더했다.
     1) 보기 모드: 단면 / 양면 / 자동 + 두 쪽 기준(표지 단독 ⇄ 1-2 펼침)
     2) 화면 보정: 밝기·대비·선명도 슬라이더 + 초기화, 90도 회전, 전체 화면, 배경 밝게/어둡게
     3) 쪽 목록 썸네일 그리드(지연 로딩) + 확대 위치 미니맵
     4) 책갈피 / 이어보기 / 현재 쪽 링크 복사(URL 직접 진입)
     5) 잡지 목차 드로어(실제 지면을 확인해 만든 섹션 목록)
     6) 우클릭·드래그·인쇄 방지 등 기존 열람 정책 유지
   v1.38b: 모바일에서 글씨가 뭉개지던 두 원인을 고쳤다.
     - 선명도 커널의 모서리 4칸이 -a라 합계가 1-4a(어두워짐)였던 것을 모서리 0·합계 1인
       4방향 언샤프(0,-a,0,-a,1+4a,-a,0,-a,0)로 바로잡고, ImageData에 직접 적용한다.
     - 캔버스에 CSS filter:url(#svgFilter)를 걸면 모바일 Chrome/WebView가 캔버스를 1x로
       다시 래스터라이즈해 DPR 고해상도가 무력화되므로 SVG 필터를 완전히 걷어냈다.
       밝기·대비는 해상도에 영향이 없는 CSS brightness()/contrast()만 쓴다.
     - 캔버스 버퍼는 100% 보기에서도 max(pw*dpr, 원본 크기) 이상, 상한은 원본의 2배.
   v1.38c: 뷰어를 닫아도 자료실 카드의 '이어보기·책갈피' 숫자가 새로고침·탭 이동 전까지
     그대로이던 문제를 고쳤다.
     - close()가 저장만 하고 카드를 다시 그리지 않아, 쪽을 넘긴 뒤 320ms 디바운스가 돌기
       전에 닫으면 카드가 옛 숫자를 들고 있었다. 닫는 모든 경로(닫기 버튼·ESC·주소 변경)가
       지나는 close()에서 대기 중인 진행 저장을 확정하고 paintCardsProgress()를 부른다.
     - 책갈피는 담거나 지울 때 카드를 다시 그리지 않아 닫아도 개수가 그대로였다.
       toggleBookmark()에서도 바로 반영한다.
   index.html의 openMagazine()이 이 모듈로 넘긴다. 이 파일과 pa-magv-v138.css를 지우면 v1.37 동작으로 돌아간다. */
(function () {
  'use strict';
  var LS = {
    mode: 'pa-mag-mode', pair: 'pa-mag-pair', adj: 'pa-mag-adj', bg: 'pa-mag-bg',
    rot: 'pa-mag-rot', bm: 'pa-mag-bookmarks', prog: 'pa-mag-progress', sharp: 'pa-mag-sharp'
  };
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
  function lsJson(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v && typeof v === 'object' ? v : d; } catch (e) { return d; } }
  function lsJsonSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ── 목차: 각 섹션의 실제 지면(표지 목차 + 그 페이지)을 직접 열어 확인한 목록 ── */
  var TOC = {
    'gamechamp-1993-02-special': [
      { p: 3, k: '목차', t: '베스트 게임 「완전 공략집」 목차' },
      { p: 4, k: '슈퍼패미컴', t: '화이널 환타지 V — 제1부: 모험을 시작하기 전에 (등장인물)' },
      { p: 5, k: '슈퍼패미컴', t: '등장인물 · 직업(JOB) 시스템에 관하여 · 각 직업 소개 ①' },
      { p: 6, k: '슈퍼패미컴', t: '각 직업 소개 ②' },
      { p: 7, k: '슈퍼패미컴', t: '각 직업 소개 ③' },
      { p: 8, k: '슈퍼패미컴', t: '마법과 특수공격 — 흑마법 · 백마법 · 마법검 · 시공마법' },
      { p: 9, k: '슈퍼패미컴', t: '청마법 · 소환마법 · 소몽물 · 무기·방어구·아이템 리스트' },
      { p: 10, k: '슈퍼패미컴', t: '방어구 · 아이템 리스트' },
      { p: 11, k: '슈퍼패미컴', t: '커맨드 설명 — 메인 커맨드 · 서브 커맨드' },
      { p: 12, k: '슈퍼패미컴', t: '장비 · 상태 · 콘피그 · 세이브' },
      { p: 13, k: '슈퍼패미컴', t: '컨트롤러 조작법 — 제2부 벗슈의 모험 시작하기 전에 · UNIT 0. 오프닝' },
      { p: 14, k: '슈퍼패미컴', t: 'UNIT 1. 운석이 떨어진 곳' },
      { p: 15, k: '슈퍼패미컴', t: 'UNIT 2. 산길 · UNIT 3. 해적동굴' },
      { p: 16, k: '슈퍼패미컴', t: 'UNIT 4. 바람의 신전' },
      { p: 17, k: '슈퍼패미컴', t: 'UNIT 5. 풀 마을 · UNIT 6. 토르나 운하' },
      { p: 18, k: '슈퍼패미컴', t: 'UNIT 7. 배들의 무덤' },
      { p: 19, k: '슈퍼패미컴', t: 'UNIT 8. 카르벤 마을 · UNIT 9. 북쪽의 산' },
      { p: 20, k: '슈퍼패미컴', t: 'UNIT 10. 웜스 마을과 탑' },
      { p: 21, k: '슈퍼패미컴', t: 'UNIT 11. 웜스의 운석 · UNIT 12. 칼날의 마을과 성' },
      { p: 22, k: '슈퍼패미컴', t: 'UNIT 13. 화력선 · UNIT 14. 칼날의 성' },
      { p: 23, k: '슈퍼패미컴', t: 'UNIT 15. 고대도서관' },
      { p: 24, k: '슈퍼패미컴', t: 'UNIT 16. 자콜 마을' },
      { p: 25, k: '슈퍼패미컴', t: 'UNIT 19. 이스트리 마을 · UNIT 20. 렉스 마을' },
      { p: 26, k: '슈퍼패미컴', t: 'UNIT 17. 자브의 동굴 · UNIT 18. 크리센토 마을' },
      { p: 27, k: '슈퍼패미컴', t: 'UNIT 21. 고대도서관 · UNIT 22. 유사의 사막' },
      { p: 28, k: '슈퍼패미컴', t: 'UNIT 23. 폐허의 마을 · UNIT 24. 삼일월도' },
      { p: 29, k: '슈퍼패미컴', t: 'UNIT 25. 타이쿤성' },
      { p: 30, k: '슈퍼패미컴', t: 'UNIT 25-1. 봄의 크리스탈 · UNIT 26. 통카 유적' },
      { p: 31, k: '슈퍼패미컴', t: 'UNIT 27. 위프' },
      { p: 33, k: '슈퍼패미컴', t: 'UNIT 28. 엑스데스의 감옥' },
      { p: 34, k: '슈퍼패미컴', t: 'UNIT 29. 루골 마을 · UNIT 30. 전설의 12 무기' },
      { p: 35, k: '슈퍼패미컴', t: 'UNIT 31. 모구리의 숲 · UNIT 32. 가라프의 성' },
      { p: 36, k: '슈퍼패미컴', t: 'UNIT 33. 케루브 마을' },
      { p: 37, k: '슈퍼패미컴', t: 'UNIT 34. 비룡의 계곡' },
      { p: 38, k: '슈퍼패미컴', t: 'UNIT 35. 바루국의 성(가라프의 성) · UNIT 36. 기드의 섬' },
      { p: 39, k: '슈퍼패미컴', t: 'UNIT 37. 재자의 환대 · UNIT 38. 배리어의 탑' },
      { p: 40, k: '슈퍼패미컴', t: 'UNIT 39. 기드의 집' },
      { p: 41, k: '슈퍼패미컴', t: 'UNIT 40. 무아의 마을 · UNIT 41. 무아의 대삼림' },
      { p: 43, k: '슈퍼패미컴', t: 'UNIT 42. 엑스데스성' },
      { p: 44, k: '슈퍼패미컴', t: 'UNIT 43. 타이쿤의 성 · UNIT 44. 보코와 화리스' },
      { p: 45, k: '슈퍼패미컴', t: 'UNIT 45. 기드의 동굴' },
      { p: 46, k: '슈퍼패미컴', t: 'UNIT 46. 고대도서관 · UNIT 47. 피라미드의 석판' },
      { p: 47, k: '슈퍼패미컴', t: 'UNIT 48. 장로의 숲 · UNIT 49. 석판들… 그리고, 12개의 무기' },
      { p: 48, k: '슈퍼패미컴', t: 'UNIT 50. 차원의 틈새로 가기 전에 · UNIT 51. 차원의 틈새, 그리고…' },
      { p: 49, k: '부록', t: '게임챔프 통신판매 이용안내' },
      { p: 50, k: '인터뷰', t: '「아마노 요시타카」 단독 인터뷰 — “내 영혼을 그려 넣었습니다”' },
      { p: 52, k: '슈퍼패미컴', t: '중장기병 발켄 — 스테이지 1 아레리얼 공략' },
      { p: 54, k: '슈퍼패미컴', t: '발켄 — 스테이지 2 케도의 소굴 철저 분석' },
      { p: 56, k: '슈퍼패미컴', t: '발켄 — 스테이지 3 전반 공략' },
      { p: 58, k: '슈퍼패미컴', t: '발켄 — 스테이지 3 후반 공략' },
      { p: 61, k: '슈퍼패미컴', t: '발켄 — 스테이지 5 탈출셔틀 에스포월 · 스테이지 6 대공 방어 시설' },
      { p: 62, k: '메가드라이브', t: '랜드스토커 — 던전 스페셜 가이드' },
      { p: 63, k: '메가드라이브', t: '랜드스토커 — 소지의 신전' },
      { p: 64, k: '메가드라이브', t: '랜드스토커 — 밀의 탑' },
      { p: 66, k: '메가드라이브', t: '랜드스토커 — 그린 메이즈' },
      { p: 67, k: '메가드라이브', t: '랜드스토커 — 용암의 동굴' },
      { p: 68, k: '메가드라이브', t: '랜드스토커 — 고대의 동굴' },
      { p: 69, k: '메가드라이브', t: '랜드스토커 — 호수의 신전' },
      { p: 72, k: '메가드라이브', t: '랜드스토커 — 산악지대' },
      { p: 73, k: '독자코너', t: '게임챔프 창간기념 「보너스 행운 대전집」 추가분 당첨자 발표' },
      { p: 74, k: '아케이드', t: '아랑전설 특별만화 제2화 「새로운 결투」' },
      { p: 78, k: '아케이드', t: '아랑전설 II — SNK가 자신을 갖고 발표한 아랑전설 속편!!' },
      { p: 81, k: '독자코너', t: '애독자 엽서' }
    ],
    'gamechamp-1993-03': [
      { p: 20, k: '목차', t: '게임챔프 1993년 3월호 목차' },
      { p: 25, k: '챔프 정보국', t: '챔프 정보국' },
      { p: 31, k: '차트', t: '히트 게임 차트' },
      { p: 35, k: '칼럼', t: '명인의 게임평가' },
      { p: 39, k: '특보', t: '스트리트 화이터 2 「대쉬 터보」 비밀 테크닉 지상공개!' },
      { p: 41, k: '긴급속보', t: '현대 「성검전설 2」 국내 동시발매 결정! 긴급입수 전격공개!!' },
      { p: 45, k: 'NEW SOFT', t: '「드래곤 볼 Z」 바코드 게임' },
      { p: 49, k: 'NEW SOFT', t: '타즈 매니아' },
      { p: 51, k: 'NEW SOFT', t: '기기괴계' },
      { p: 53, k: 'NEW SOFT', t: '슈퍼퐁' },
      { p: 55, k: '스페셜 기획', t: '「휴대용 게임기」를 사랑하자! — 휴대용 게임기의 모든 것' },
      { p: 59, k: '현장취재', t: '미국 ’93 CES쇼를 가다 「32비트 게임기 첫 선」' },
      { p: 61, k: '추적', t: '이것이 알고 싶다 — “UFO의 실체를 밝힌다”' },
      { p: 63, k: '기획정보 I', t: '일본 ’92 게임 아카데미상 시상식 「영예를 안은 기종별 최고의 작품들」' },
      { p: 71, k: '읽을거리', t: '애니메이션 세계 — 14년 자랑하는 건담의 변천사' },
      { p: 75, k: '챔프 캘린더', t: '챔프 캘린더 1993. 2' },
      { p: 77, k: '읽을거리', t: '비디오월드 — 오렌지 로드' },
      { p: 80, k: '기획정보 II', t: '「소닉 2」 금단의 비법 대공개!' },
      { p: 83, k: '특보', t: '패밀리용 명작 「드래곤 퀘스트 I·II」 수퍼패미컴용으로 등장!' },
      { p: 85, k: '기획정보 III', t: '히트 게임뮤직 CD와 게임비디오 베스트 10' },
      { p: 87, k: 'COMING SOON', t: '마장사가' },
      { p: 89, k: 'COMING SOON', t: '에스페란자' },
      { p: 91, k: 'COMING SOON', t: '테드 댄스' },
      { p: 93, k: 'COMING SOON', t: '스타폭스' },
      { p: 96, k: 'COMING SOON', t: '다라이어스 III' },
      { p: 97, k: 'COMING SOON', t: '수퍼 차이나즈 월드 · 분노의 오세' },
      { p: 99, k: 'COMING SOON', t: '돗지볼 시작, 전원 집합' },
      { p: 101, k: 'COMING SOON', t: '머슬 봄버' },
      { p: 103, k: '특별취재', t: '일본 유학정보 ① 요요기 애니메이션 학원' },
      { p: 107, k: '읽을거리', t: '챔프 정기구독자 일본견학기 「정기구독이 행운 가져왔어요!」' },
      { p: 113, k: '미니정보', t: '기분에 따른 게임 선택' },
      { p: 115, k: '읽을거리', t: '명작 에세이 — 슈팅 게임의 세계' },
      { p: 118, k: '읽을거리', t: '베스트 페이스' },
      { p: 119, k: '독자코너', t: '틴틴 스튜디오' },
      { p: 122, k: '독자코너', t: 'UFO를 찾아라 · 이달의 베스트 캐릭터' },
      { p: 123, k: '독자코너', t: '챔프 클럽' },
      { p: 128, k: '읽을거리', t: '전문점 탐방 — 챔프 신문고' },
      { p: 129, k: '독자코너', t: '보너스 환상특급' },
      { p: 131, k: '독자코너', t: '틴틴 갤러리' },
      { p: 133, k: '읽을거리', t: '챔프 게임교실 제4회 — 게임개발 이렇게 합니다' },
      { p: 135, k: '독자코너', t: '챔프 마당' },
      { p: 136, k: '읽을거리', t: '명예기자 발언대' },
      { p: 137, k: '읽을거리', t: '금단의 비법' },
      { p: 141, k: '독자코너', t: '버그를 잡아라' },
      { p: 143, k: '독자코너', t: '갱훈장' },
      { p: 144, k: '읽을거리', t: '게임 일본어 강좌' },
      { p: 145, k: '정보', t: '신작 발매 정보' },
      { p: 147, k: '부록', t: '정기구독 신청 안내 · 판권' }
    ],
    'gamechamp-1993-03-special': [
      { p: 3, k: '목차', t: '베스트 게임 「완전 공략집」 목차' },
      { p: 4, k: '메가드라이브', t: '베어너클 II' },
      { p: 5, k: '메가드라이브', t: '베어너클 II — 기본기' },
      { p: 6, k: '메가드라이브', t: '베어너클 II — 필살기의 승패를 좌우한다' },
      { p: 7, k: '메가드라이브', t: '베어너클 II — 스테이지 1 「도시에서」' },
      { p: 9, k: '메가드라이브', t: '베어너클 II — 스테이지 2 「밤중의 철교」' },
      { p: 10, k: '메가드라이브', t: '베어너클 II — 스테이지 3 「공원」 · 스테이지 4 「스타디움」' },
      { p: 12, k: '메가드라이브', t: '베어너클 II — 스테이지 5 · 스테이지 6' },
      { p: 13, k: '메가드라이브', t: '베어너클 II — 스테이지 7 「팩토리」 · 스테이지 8 「최후의 결전」' },
      { p: 14, k: '메가드라이브', t: '중장기병 레이노스' },
      { p: 18, k: '메가드라이브', t: '레이노스 — 스테이지 1 공략' },
      { p: 20, k: '메가드라이브', t: '레이노스 — 게임의 특징' },
      { p: 21, k: '메가드라이브', t: '미키와 도날드' },
      { p: 23, k: '메가드라이브', t: '미키와 도날드 — 시작하기 전에' },
      { p: 24, k: '메가드라이브', t: '미키와 도날드 — 제2스테이지 구름' },
      { p: 25, k: '메가드라이브', t: '미키와 도날드 — 제3스테이지' },
      { p: 26, k: '메가드라이브', t: '미키와 도날드 — 제4스테이지 도서관' },
      { p: 27, k: '메가드라이브', t: '미키와 도날드 — 제5스테이지' },
      { p: 28, k: '슈퍼패미컴', t: '스포츠 게임 빅3 ① 슈퍼 화이어 프로레슬링 II' },
      { p: 29, k: '슈퍼패미컴', t: '슈퍼 화이어 프로레슬링 II — 컨트롤러 조작법' },
      { p: 30, k: '슈퍼패미컴', t: '슈퍼 화이어 프로레슬링 II — 선수 소개' },
      { p: 37, k: '메가드라이브', t: '스포츠 게임 빅3 ② R.B.I. 4 프로야구' },
      { p: 38, k: '메가드라이브', t: 'R.B.I. 4 프로야구 — 플레이 보이' },
      { p: 40, k: '패밀리', t: '스포츠 게임 빅3 ③ 패미스타 ’93 야구' },
      { p: 44, k: '슈퍼패미컴', t: '화이널 환타지 V — 10개의 전설편' },
      { p: 45, k: '슈퍼패미컴', t: '화이널 환타지 V — 나크 스포츠 신문 · 게임의 시스템' },
      { p: 47, k: '슈퍼패미컴', t: '화이널 환타지 V — 꿈의 전사 · 직업의 힘' },
      { p: 48, k: '슈퍼패미컴', t: '화이널 환타지 V — 마법의 램프 · 특수효과를 지닌 아이템들 · 전설 3 청마법편' },
      { p: 49, k: '슈퍼패미컴', t: '화이널 환타지 V — 마법의 탤런트 · 전설 4 흑마법편' },
      { p: 50, k: '슈퍼패미컴', t: '화이널 환타지 V — 골드 소환 · 기술 · 전설 5' },
      { p: 51, k: '슈퍼패미컴', t: '화이널 환타지 V — 전설 7 소환수전' },
      { p: 52, k: '슈퍼패미컴', t: '화이널 환타지 V — 소환수사전 · 전설 8 최고의 직업! · 어빌리티 육성' },
      { p: 54, k: '슈퍼패미컴', t: '마리오 페인트' },
      { p: 55, k: '슈퍼패미컴', t: '마리오 페인트 — 신기루의 마을' },
      { p: 56, k: '슈퍼패미컴', t: '마리오 페인트 — 마리오 페인트에 대하여' },
      { p: 58, k: '슈퍼패미컴', t: '란마 1/2 — 폭열난투편' },
      { p: 63, k: '슈퍼패미컴', t: '란마 1/2 — 등장인물의 기술과 특징' },
      { p: 65, k: '메가드라이브', t: '독자공략 — 썬더포스 IV' },
      { p: 66, k: '패밀리', t: '열혈 격투전설' },
      { p: 71, k: '패밀리', t: 'SD건담 가챠폰전사 5' },
      { p: 78, k: 'CD-ROM 정보국', t: 'CD 소닉' },
      { p: 80, k: 'CD-ROM 정보국', t: '화이널 화이트 CD' },
      { p: 82, k: '읽을거리', t: '스트리트 파이터 II 만화 — 한국의 게임 클럽 탐구' },
      { p: 90, k: '아케이드', t: '골든 엑스 II' },
      { p: 92, k: '아케이드', t: '아랑전설 2' },
      { p: 101, k: '독자코너', t: '애독자 엽서' }
    ],
    'gamechamp-1993-02': [
      { p: 26, k: '목차', t: '게임챔프 1993년 2월호 목차' },
      { p: 33, k: '챔프 정보국', t: '챔프 정보국' },
      { p: 37, k: '차트', t: '히트 게임 차트' },
      { p: 41, k: '칼럼', t: '명인의 게임평가' },
      { p: 45, k: '특보', t: '「드래곤볼Z II」 — 초무외전편 (SFC)' },
      { p: 49, k: '특별취재', t: '1993년 신년 특별취재 — 세가사 전격 인터뷰 「「소닉」으로 「마리오」 열풍 잠재우겠다」' },
      { p: 54, k: '현장취재', t: '’92 「세가 유성 월드 쇼」를 가다' },
      { p: 57, k: 'NEW SOFT', t: '수퍼 스타워즈' },
      { p: 59, k: 'NEW SOFT', t: '마이커 도날드 — 이상한 매직박스' },
      { p: 62, k: 'NEW SOFT', t: '열혈전투전설' },
      { p: 63, k: 'NEW SOFT', t: '레드 아리마 II' },
      { p: 65, k: 'NEW SOFT', t: 'T.M.N.T — 돌아온 쥬레디' },
      { p: 67, k: 'NEW SOFT', t: 'SD 건담 가챠폰 전사 5' },
      { p: 69, k: 'NEW SOFT', t: '드래곤볼Z-III — 천하제일 무투회' },
      { p: 71, k: 'NEW SOFT', t: 'R.B.I 4 프로야구' },
      { p: 73, k: 'NEW SOFT', t: '란마 1/2 — 폭열난투편' },
      { p: 75, k: 'CD-ROM 정보국', t: '「샤크」 I' },
      { p: 78, k: 'CD-ROM 정보국', t: '「샤크」 II' },
      { p: 81, k: '챔프 캘린더', t: '챔프 캘린더 1993' },
      { p: 83, k: '특보', t: '「베어너클 II」 — 납치된 친구를 구출하기 위해 4명의 젊은이들이 악에 도전!!' },
      { p: 89, k: 'COMING SOON', t: '돌아온 배트맨 (89) · 킥 복싱 (91) · 스노우 브로스 · 에어리언 3 (92)' },
      { p: 93, k: '긴급속보', t: '국내 동시발매 첫 작품 「울티메이트 화이터」 전격공개' },
      { p: 97, k: '스페셜 기획', t: '500명에게 물어본 ’92 인기게임 총결산' },
      { p: 101, k: '기획정보', t: '기획정보 I — 「스트리트 화이터2」 비밀 데이터' },
      { p: 105, k: '기획정보', t: '기획정보 II — 새로운 봄 일으키는 「바코드 게임기」' },
      { p: 108, k: '읽을거리', t: '명작에세이 — 마리오의 여행' },
      { p: 111, k: '읽을거리', t: '게임박물관 — 화이널 환타지 III' },
      { p: 115, k: '읽을거리', t: '비디오월드 — SD건담 0083' },
      { p: 118, k: '읽을거리', t: '베스트 페이스 — BBS 화제작' },
      { p: 119, k: '스페셜 소프트', t: '국내 3대 빅 소프트 최신작 대공개 I — 장군의 아들' },
      { p: 123, k: '스페셜 소프트', t: '국내 3대 빅 소프트 최신작 대공개 II — 토토 어드벤처' },
      { p: 125, k: '스페셜 소프트', t: '국내 3대 빅 소프트 최신작 대공개 III — 개구장이 까치' },
      { p: 127, k: '독자코너', t: '틴틴 스튜디오' },
      { p: 130, k: '독자코너', t: '하비 스페이스' },
      { p: 131, k: '독자코너', t: '챔프 클럽' },
      { p: 134, k: '읽을거리', t: '전문점탐방 — 베스트 캐릭터' },
      { p: 135, k: '독자코너', t: '보너스 환상특급' },
      { p: 137, k: '독자코너', t: '틴틴 갤러리' },
      { p: 139, k: '읽을거리', t: '챔프 게임교실 — 제3회 게임개발 이렇게 합니다' },
      { p: 141, k: '독자코너', t: '챔프 마당' },
      { p: 142, k: '읽을거리', t: '명예기자 발언대' },
      { p: 143, k: '읽을거리', t: '금단의 비법' },
      { p: 147, k: '독자코너', t: '버그를 잡아라' },
      { p: 149, k: '독자코너', t: '갱훈장' },
      { p: 150, k: '읽을거리', t: '게임 일본어 강좌' },
      { p: 151, k: '정보', t: '신작 발매 정보' }
    ],
    'gamechamp-1993-01-special': [
      { p: 2, k: '목차', t: '베스트 게임 「완전 공략집」 목차' },
      { p: 3, k: '슈퍼패미컴', t: '아랑전설' },
      { p: 4, k: '슈퍼패미컴', t: '아랑전설 캐릭터 가이드 — 캐릭터가 매우 크다 · 대전 캐릭터가 풍부하다' },
      { p: 5, k: '슈퍼패미컴', t: '전 캐릭터 일격필살 — 필살기 해설' },
      { p: 6, k: '슈퍼패미컴', t: '아랑전설 — 테리 보가드' },
      { p: 7, k: '슈퍼패미컴', t: '아랑전설 — 앤디 보가드' },
      { p: 8, k: '슈퍼패미컴', t: '아랑전설 — 조 히가시' },
      { p: 9, k: '슈퍼패미컴', t: '아랑전설 — 덕킹' },
      { p: 10, k: '슈퍼패미컴', t: '아랑전설 — 마이클 맥스' },
      { p: 11, k: '슈퍼패미컴', t: '아랑전설 — 화자이' },
      { p: 12, k: '슈퍼패미컴', t: '아랑전설 — 빌리 칸 · 기스 하워드' },
      { p: 13, k: '슈퍼패미컴', t: '전해의 스테이지 — 8개 스테이지 해설' },
      { p: 15, k: '슈퍼패미컴', t: '아랑전설 특별만화 「새로운 결투」' },
      { p: 19, k: '슈퍼패미컴', t: '진·여신전생' },
      { p: 20, k: '슈퍼패미컴', t: '진·여신전생 — 장비하고 있는 도구 · 종합능력' },
      { p: 22, k: '슈퍼패미컴', t: '진·여신전생 — 마법은 다음에 간다 (공격마법 · 공격보조마법)' },
      { p: 23, k: '슈퍼패미컴', t: '진·여신전생 — 사신에 대해' },
      { p: 25, k: '슈퍼패미컴', t: '진·여신전생 — 악마능력 설명' },
      { p: 27, k: '슈퍼패미컴', t: '진·여신전생 — 게임진행의 필수' },
      { p: 32, k: '슈퍼패미컴', t: '진·여신전생 — 7 마지막의 사원' },
      { p: 37, k: '슈퍼패미컴', t: '젤다의 전설 — 신들의 트라이포스' },
      { p: 38, k: '슈퍼패미컴', t: '젤다의 전설 — 아이템' },
      { p: 39, k: '슈퍼패미컴', t: '자! 시작이다, 공주를 찾아서' },
      { p: 40, k: '슈퍼패미컴', t: '페가시스의 구두와 두번째 펜던트' },
      { p: 41, k: '슈퍼패미컴', t: '마스터 소드와 사파리의 대결' },
      { p: 42, k: '슈퍼패미컴', t: '둘째 · 셋째 · 넷째 크리스탈' },
      { p: 43, k: '슈퍼패미컴', t: '다섯째 크리스탈 · 여섯째 크리스탈' },
      { p: 44, k: '슈퍼패미컴', t: '가논의 대결' },
      { p: 46, k: '슈퍼패미컴', t: '슈퍼마리오 월드' },
      { p: 47, k: '슈퍼패미컴', t: '컨트롤 패드 테크닉 · ITEM · 게임에 앞서 · 코스 1' },
      { p: 48, k: '슈퍼패미컴', t: '코스 2 ~ 코스 5' },
      { p: 49, k: '슈퍼패미컴', t: '코스 6 · 쿠파 공략법 · 숨겨진 특급 테크닉' },
      { p: 50, k: '메가드라이브', t: '삼국지 III' },
      { p: 57, k: '메가드라이브', t: '삼국지 III — IX. 이벤트' },
      { p: 62, k: '메가드라이브', t: '삼국지 III — 189년 1월 시나리오' },
      { p: 65, k: '메가드라이브', t: '삼국지 III — 대통일 목전' },
      { p: 66, k: '메가드라이브', t: '삼국지 III — 조조의 대변! · 유표군과의 전쟁' },
      { p: 68, k: '메가드라이브', t: '소닉 II — 소닉과 탈의 초음속 대모험!!' },
      { p: 69, k: '메가드라이브', t: '소닉 II — 3 불스 지역 (AQUATIC RUN ZONE)' },
      { p: 70, k: '메가드라이브', t: '소닉 II — 6 불가사의한 동굴지역 (MYSTIC CAVE ZONE)' },
      { p: 71, k: '메가드라이브', t: '소닉 II — 9 강공지역 (SKY CHASE ZONE)' },
      { p: 72, k: '메가드라이브', t: '소닉 II — 2인 동시 플레이 · 스페셜 스테이지' },
      { p: 73, k: '부록', t: '게임챔프 창간기념 「보너스 행운 대전집」 당첨자발표' },
      { p: 78, k: '독자코너', t: '게임챔프 제2기 챔프클럽회원 모집' },
      { p: 79, k: '부록', t: '정기구독 신청 안내' },
      { p: 80, k: '부록', t: '정기구독 신청서' }
    ],
    'gamechamp-1993-01-bonus': [
      { p: 2, k: '나이트 건담 이야기 3', t: '게임을 시작하기에 앞서 — 전설의 기사단' },
      { p: 3, k: '나이트 건담 이야기 3', t: '스토리 — 전설의 기사단' },
      { p: 4, k: '나이트 건담 이야기 3', t: '기체 소개 — 중전사 해비건담' },
      { p: 5, k: '나이트 건담 이야기 3', t: '기체 소개 — 투사 F-90Jr' },
      { p: 6, k: '시스템', t: '컨트롤 조작법' },
      { p: 7, k: '시스템', t: '도구상점 · 상점' },
      { p: 8, k: '시스템', t: 'STATUS(상태) 화면' },
      { p: 9, k: '시스템', t: '전투 화면에 관하여' },
      { p: 10, k: '시스템', t: '명령(めいれい)에 관하여' },
      { p: 11, k: '시스템', t: '공격전 아이템 목록' },
      { p: 12, k: '공략', t: '벨하스트 마을 · 센티넬 마을' },
      { p: 13, k: '공략', t: '동쪽의 숲' },
      { p: 14, k: '공략', t: '라날마을' },
      { p: 15, k: '공략', t: '기드리아 초원' },
      { p: 17, k: '공략', t: '아이릿슈 마을' },
      { p: 18, k: '공략', t: '노스 마을' },
      { p: 19, k: '공략', t: '아이릿슈 요새' },
      { p: 20, k: '공략', t: '아일마을' },
      { p: 21, k: '공략', t: '초돈마을' },
      { p: 22, k: '공략', t: '잡의 숲 · 위프의 계곡' },
      { p: 23, k: '공략', t: '제단의 요새' },
      { p: 24, k: '공략', t: '제단의 요새 (2)' },
      { p: 25, k: '공략', t: '체스터 마을' },
      { p: 27, k: '공략', t: '호수 남쪽의 사당' },
      { p: 28, k: '공략', t: '올베미의 저택' },
      { p: 29, k: '공략', t: '슬픔의 계곡' },
      { p: 30, k: '공략', t: '리바프 마을 · 랑카 마을' },
      { p: 31, k: '공략', t: '불사조의 저택' },
      { p: 33, k: '공략', t: '자비로니아' },
      { p: 34, k: '공략', t: '론데니온' },
      { p: 35, k: '공략', t: '성검의 샘, 그리고 세계의 유적' },
      { p: 37, k: '공략', t: '대단원' },
      { p: 38, k: '부록', t: 'Q&A 코너' }
    ],
    'gamechamp-1993-01': [
      { p: 18, k: '챔프 정보국', t: '챔프 정보국' },
      { p: 25, k: '읽을거리', t: '베스트 페이스' },
      { p: 26, k: '차트', t: '히트 게임차트' },
      { p: 28, k: '읽을거리', t: '베스트 캐릭터' },
      { p: 31, k: '칼럼', t: '명인의 게임평가' },
      { p: 34, k: 'NEW SOFT', t: '실버서가' },
      { p: 38, k: 'NEW SOFT', t: '크라잉' },
      { p: 40, k: 'NEW SOFT', t: 'PC 전인' },
      { p: 42, k: 'NEW SOFT', t: '로드모나크' },
      { p: 48, k: 'NEW SOFT', t: '코스모 갱터 비디오' },
      { p: 52, k: '긴급속보', t: '12월 6일 발매결정! 「화이널 환타지 V」 대공개' },
      { p: 58, k: '읽을거리', t: '비디오 월드 — 화이트 스타 스토리' },
      { p: 62, k: '읽을거리', t: '명작에세이 — RPG의 세계' },
      { p: 66, k: '스페셜 기획', t: '게임 디자이너가 되는 길 I — 국내 게임 개발 업체 취업정보' },
      { p: 70, k: '스페셜 기획', t: '게임 디자이너가 되는 길 II — 일본 대표하는 「유명 RPG 게임 디자이너」들' },
      { p: 74, k: '특보', t: '12월 4일 발매! 「록맨5 오리지널」 탄생전모' },
      { p: 84, k: '챔프 캘린더', t: '챔프 캘린더' },
      { p: 86, k: '기획정보', t: '게임 액세서리 총집합' },
      { p: 90, k: '기획정보', t: '어드벤처 게임의 향후 전망' },
      { p: 98, k: '기획정보', t: '일본 「게임 아카데미상 시상식」' },
      { p: 101, k: 'CD-ROM 정보국', t: '다크 위저드 — 되살아난 악혼의 마도사' },
      { p: 104, k: 'CD-ROM 정보국', t: '초시공 요새 마크로스' },
      { p: 106, k: 'COMING SOON', t: '반속 영웅 (106) · 컴뱃 라이브스 (108) · 에어리안 대 프레데터 (109)' },
      { p: 110, k: 'COMING SOON', t: '파워 애슐리 (110) · T.M.N.T (112) · 베어너클 II (115)' },
      { p: 116, k: 'COMING SOON', t: '제노 II · 검 · 마장기신 (116) · 유럽전선 · 킥 복싱 (117)' },
      { p: 118, k: 'COMING SOON', t: '프로풋볼 · 프로하키 · 로드러쉬 (118) · 볼버맨 (119) · 엘파리아 (120)' },
      { p: 123, k: 'COMING SOON', t: 'SD 건담 가챠폰 전사 V' },
      { p: 124, k: '아케이드', t: '월드히어로' },
      { p: 127, k: '아케이드', t: '버키 오헤어' },
      { p: 128, k: '게임박물관', t: '축구 게임 한계 극복한 캡틴 쯔바사' },
      { p: 131, k: '독자코너', t: '틴틴 스튜디오' },
      { p: 135, k: '독자코너', t: '하비스페이스' },
      { p: 136, k: '독자코너', t: '챔프 클럽' },
      { p: 142, k: '독자코너', t: '보너스 환상특급' },
      { p: 143, k: '읽을거리', t: '전문점탐방' },
      { p: 146, k: '독자코너', t: '틴틴 갤러리' },
      { p: 148, k: '독자코너', t: '챔프 게임교실 — 제2회 게임개발 이렇게 합니다' },
      { p: 150, k: '독자코너', t: '챔프마당' },
      { p: 152, k: '독자코너', t: '알림' },
      { p: 153, k: '읽을거리', t: '명예기자 발언대' },
      { p: 154, k: '읽을거리', t: '금단의 비법' },
      { p: 158, k: '독자코너', t: '버그를 잡아라' },
      { p: 160, k: '독자코너', t: '갱훈장' },
      { p: 161, k: '읽을거리', t: '게임일본어 강좌' },
      { p: 162, k: '정보', t: '신작 발매 정보' }
    ],
    'gamechamp-1992-12': [
      { p: 20, k: '챔프 정보국', t: '챔프 정보국' },
      { p: 26, k: '차트', t: '히트 게임차트' },
      { p: 31, k: '칼럼', t: '명인의 게임 평가' },
      { p: 54, k: '긴급속보', t: '12월 6일 발매 결정! 「화이널 판타지 V」 대공개' },
      { p: 60, k: '읽을거리', t: '명작에세이 — 시뮬레이션 게임기행' },
      { p: 64, k: '읽을거리', t: '비디오 월드 — 생쥐구조대' },
      { p: 67, k: '읽을거리', t: '베스트 캐릭터' },
      { p: 68, k: '특보', t: '「드래곤퀘스트 V」 엔딩 이후 숨겨진 스테이지 최초공개' },
      { p: 76, k: '스페셜 기획', t: '게임 매니아의 특이한 행동패턴' },
      { p: 82, k: '챔프 캘린더', t: '챔프 캘린더' },
      { p: 84, k: '특별취재', t: '「닌텐도」 단독 인터뷰 — 게임챔프 창간 축하' },
      { p: 88, k: '게임박물관', t: '「슈퍼마리오 III」가 만들어지기까지' },
      { p: 92, k: '현장취재', t: '일본 CSG쇼 92 — 미리 가본 올 겨울의 게임세계' },
      { p: 96, k: '읽을거리', t: '챔돌이 카메라 — CD제작 배경 스토리' },
      { p: 98, k: '핸디겜보이', t: '핸디겜보이 — 베어너클 뉴레밍즈, 마리오랜드' },
      { p: 100, k: '미니겜보이', t: '미니겜보이 — 슈퍼마리오랜드 2, 마키시리즈' },
      { p: 102, k: '아케이드', t: '용호의 권' },
      { p: 110, k: '아케이드', t: '천지를 먹다 II' },
      { p: 113, k: 'CD-ROM 정보국', t: '타임걸 (시공을 초월한 여자)' },
      { p: 116, k: '게임 스페셜', t: '스내처' },
      { p: 120, k: 'COMING SOON', t: '진·여신전생 (120) · 증장기병 발렌 (122) · 마키마우스 매직 어드벤처 (124)' },
      { p: 126, k: 'COMING SOON', t: '제국의 역습 · 내일의 죠 (128) · 포폴리스 II (129)' },
      { p: 131, k: '독자코너', t: '틴틴 스튜디오' },
      { p: 135, k: '독자코너', t: '하비스 페이스' },
      { p: 136, k: '독자코너', t: '챔프 클럽' },
      { p: 145, k: '읽을거리', t: '전문점탐방' },
      { p: 146, k: '독자코너', t: '보너스 환상특급' },
      { p: 148, k: '독자코너', t: '틴틴 갤러리' },
      { p: 150, k: '독자코너', t: '챔프 게임교실' },
      { p: 152, k: '읽을거리', t: '금단의 비법' },
      { p: 160, k: '정보', t: '신작 발매정보' }
    ],
    'gamechamp-1992-12-bonus': [
      { p: 2, k: '목차', t: '베스트 게임 「완전 공략집」 목차' },
      { p: 4, k: '슈퍼패미컴', t: '슈퍼가챠폰 월드 SD건담 X' },
      { p: 12, k: '슈퍼패미컴', t: '소닉브래스타 맨' },
      { p: 18, k: '슈퍼패미컴', t: '대전략 익스퍼트' },
      { p: 26, k: '메가드라이브', t: '랜드스토커' },
      { p: 38, k: '메가드라이브', t: '소닉 II' },
      { p: 42, k: '메가드라이브', t: '삼국지 III' },
      { p: 45, k: '메가드라이브', t: '랑그리사' },
      { p: 58, k: '메가 CD', t: '원더독' },
      { p: 69, k: '패밀리', t: '문크리스탈' },
      { p: 76, k: '패밀리', t: '수호전' },
      { p: 86, k: '패밀리', t: '랑펠로' },
      { p: 98, k: 'PC엔진 CD', t: '코스믹 환타지 III' },
      { p: 110, k: '보너스', t: '행운선물 대잔치 응모티켓' }
    ],
    'netpower-2000-01': [
      { p: 39, k: 'NEWS', t: '게임 업계 소식 — in-space / Out-space' },
      { p: 47, k: '게임특집', t: '드래곤라자 온라인' },
      { p: 51, k: '게임특집', t: '디스펠' },
      { p: 55, k: '신년특집', t: '국산 온라인 게임 제작자 12인' },
      { p: 65, k: '프리뷰', t: '드로이얀 2: 절대군주' },
      { p: 69, k: '프리뷰', t: '천년 · 리얼 3D 당구 (70) · 엘리멘탈 사가 (71)' },
      { p: 73, k: '온라인 게임시사회', t: '샤이암: 더 서드 스피어 · 더 포스 커밍 (75)' },
      { p: 77, k: '온라인 게임', t: '울티마 온라인: 세컨드 에이지' },
      { p: 85, k: '온라인 게임', t: '리니지' },
      { p: 95, k: '온라인 게임', t: '바람의 나라' },
      { p: 101, k: '온라인 게임', t: '레드문' },
      { p: 107, k: '온라인 게임', t: '아크메이지' },
      { p: 111, k: '온라인 게임', t: '스타체이스' },
      { p: 115, k: '온라인 게임', t: '미르의 전설' },
      { p: 119, k: '온라인 게임', t: '헬브레스' },
      { p: 125, k: '온라인 게임', t: '다크 세이버' },
      { p: 143, k: '넷플 공략', t: '퀘이크 3: 아레나' },
      { p: 157, k: '넷플 공략', t: '언리얼 토너먼트' },
      { p: 165, k: '넷플 공략', t: '레인보우 식스: 로그 스피어' },
      { p: 178, k: '넷플 공략', t: '델타 포스 2' },
      { p: 183, k: '필승 공략', t: '피파 2000' },
      { p: 191, k: '필승 공략', t: 'NBA 라이브 2000' },
      { p: 197, k: '넷플 공략', t: '홈월드' },
      { p: 205, k: '인터넷 PC방', t: '게임방 레이다' },
      { p: 215, k: 'How to Play', t: '스타크래프트: 브루드 워' },
      { p: 223, k: 'How to Play', t: '울티마 온라인: 세컨드 에이지' },
      { p: 229, k: '흥미기획', t: '테이블 토크 롤플레잉 (T.R.P.G)' },
      { p: 251, k: '칼럼', t: "Netie's Chart" }
    ],
    'netpower-1999-12': [
      { p: 36, k: '칼럼', t: '블랙 앤 화이트 (Bluemoon)' },
      { p: 37, k: 'NEWS', t: '게임 업계 소식 — in-space / Out-space (41)' },
      { p: 45, k: '게임특집', t: '아타나시아' },
      { p: 50, k: '게임특집', t: '삼국지 인터넷' },
      { p: 53, k: '프리뷰', t: '포트리스 2 · 택틱스 커맨더스 (54) · 울티마 온라인 2 (55)' },
      { p: 57, k: '온라인 게임시사회', t: '레드문 · 퀴즈, 퀴즈 (61)' },
      { p: 63, k: '기획특집', t: '세계 3대 온라인 게임 탐구 — 울티마 온라인 · 에버퀘스트 · 애쉬론즈 콜' },
      { p: 71, k: '송년특집', t: '겨울방학특집 — 온라인 기대작 8선' },
      { p: 87, k: '온라인 게임', t: '브리타니아를 가다 — 울티마 온라인: 세컨드 에이지' },
      { p: 99, k: '온라인 게임', t: '리니지' },
      { p: 105, k: '온라인 게임', t: '스타체이스' },
      { p: 111, k: '온라인 게임', t: '영웅문' },
      { p: 117, k: '온라인 게임', t: '어둠의 전설' },
      { p: 121, k: '온라인 게임', t: '아크메이지' },
      { p: 130, k: '온라인 게임', t: '미르의 전설' },
      { p: 135, k: '온라인 게임', t: '다크 세이버' },
      { p: 155, k: '마감 공략', t: '피파 2000' },
      { p: 167, k: '마감 공략', t: 'NBA 라이브 2000' },
      { p: 179, k: '넷플 공략', t: '삼국통일' },
      { p: 211, k: '인터넷 PC방', t: '게임방 레이다' },
      { p: 221, k: 'How to Play', t: '스타크래프트: 브루드 워' },
      { p: 231, k: '기획', t: 'PC에서 즐기는 BM & DDR' },
      { p: 239, k: '하드웨어 특집', t: 'MP3 플레이어 구입 가이드' },
      { p: 251, k: '칼럼', t: "I've Got Mail" },
      { p: 253, k: '칼럼', t: "Netie's Chart" }
    ],
    'netpower-1999-10': [
      { p: 42, k: '부록 CD', t: 'Net CD — 이달의 CD 안내' },
      { p: 47, k: '칼럼', t: '타이베리안 선이 더욱 변하기를 나는 기대한다 (블루문)' },
      { p: 49, k: 'NEWS', t: '게임 업계 소식' },
      { p: 63, k: '온라인 게임 전', t: '아크메이지' },
      { p: 67, k: '특집', t: '초고속 통신망 — 두루넷 ISDN, 이게 다 뭐야' },
      { p: 71, k: '온라인 게임 전', t: '조선협객전 朝鮮俠客傳' },
      { p: 75, k: '온라인 게임 전', t: '울티마 온라인: 세컨드 에이지' },
      { p: 81, k: '온라인 게임 전', t: '리니지' },
      { p: 88, k: '온라인 게임 전', t: '다크 세이버' },
      { p: 93, k: '온라인 게임 전', t: '어둠의 전설' },
      { p: 98, k: '온라인 게임 전', t: '미르의 전설' },
      { p: 143, k: '넷플 공략', t: '툼 레이더 3' },
      { p: 153, k: '창간 특집공략', t: '커맨드 앤 컨커: 타이베리안 선 (56쪽 완벽공략)' }
    ],
    'netpower-1999-11': [
      { p: 35, k: '특집공략', t: '건담 크래프트 — 통신기를 튜닝해서 만든 최초의 화제' },
      { p: 41, k: 'NEWS', t: '게임 업계 소식' },
      { p: 49, k: '커버스토리', t: '디아블로 2 — 올 겨울 흥행 보증수표' },
      { p: 55, k: '신작 리뷰', t: '하레틱 2 (Heretic II)' },
      { p: 59, k: '신작 리뷰', t: '스페셜 오퍼스 2: 그린 베레 (Spec Ops 2)' },
      { p: 125, k: '솔루션 섹션', t: '레인보우 식스: 로그 스피어 공략' },
      { p: 141, k: '공략', t: '에이지 오브 엠파이어 2: 에이지 오브 킹스' },
      { p: 187, k: '공략', t: 'NBA 라이브 2000' }
    ]
  };

  /* ── 저장값 ── */
  var store = {
    mode: function () { var v = lsGet(LS.mode, 'auto'); return (v === 'one' || v === 'two') ? v : 'auto'; },
    pair: function () { return lsGet(LS.pair, 'cover') === 'pair'; },
    bg: function () { return lsGet(LS.bg, 'dark') === 'light' ? 'light' : 'dark'; },
    rot: function () { var v = Number(lsGet(LS.rot, '0')) || 0; return ((v % 360) + 360) % 360; },
    adj: function () {
      var d = { b: 100, c: 100, s: lsGet(LS.sharp, 'off') === 'on' ? 35 : 0 };
      var v = lsJson(LS.adj, null);
      if (v) {
        if (typeof v.b === 'number') d.b = clamp(v.b, 50, 160);
        if (typeof v.c === 'number') d.c = clamp(v.c, 50, 160);
        if (typeof v.s === 'number') d.s = clamp(v.s, 0, 100);
      } else if (lsGet(LS.sharp, '') === '') { d.s = 35; }
      return d;
    },
    bookmarks: function () { return lsJson(LS.bm, {}); },
    progress: function () { return lsJson(LS.prog, {}); }
  };
  function setBookmarks(o) { lsJsonSet(LS.bm, o); }
  function setProgress(id, page) {
    var o = store.progress();
    if (page > 1) o[id] = page; else delete o[id];
    if (o[id]) o[id + '__ts'] = Date.now();
    lsJsonSet(LS.prog, o);
  }

  var MAGV = null;
  var S = null; /* 현재 뷰어 상태 */

  function magazineList() {
    var M = window.PA_MAG && window.PA_MAG.list;
    return Array.isArray(M) ? M : [];
  }
  function magSrc(m, n) {
    if (window.PA_MAG && typeof window.PA_MAG.src === 'function') return window.PA_MAG.src(m, n);
    return m.dir + String(n).padStart(m.pad || 3, '0') + '.jpg';
  }

  /* ── 선명도(v1.38b): 캔버스 ImageData 언샤프 ──
     커널 [0, -a, 0 / -a, 1+4a, -a / 0, -a, 0] — 모서리는 0, 합계는 1이라
     밝기(평균)가 그대로 유지된다. s=0이면 아무것도 하지 않는다.
     a는 0~0.5: 기본 35에서 0.175(은은하게 또렷), 100에서 0.5(강한 언샤프). */
  function sharpA(s) { return (clamp(Number(s) || 0, 0, 100) / 100) * 0.5; }

  function unsharp(id, s) {
    var a = sharpA(s);
    if (!(a > 0)) return;
    var w = id.width, h = id.height, d = id.data;
    if (w < 3 || h < 3) return;
    var src = new Uint8ClampedArray(d);
    var c = 1 + 4 * a;
    for (var y = 1; y < h - 1; y++) {
      var row = y * w, up = row - w, dn = row + w;
      for (var x = 1; x < w - 1; x++) {
        var i = (row + x) * 4, iu = (up + x) * 4, ib = (dn + x) * 4, iL = i - 4, iR = i + 4;
        d[i] = src[i] * c - a * (src[iu] + src[ib] + src[iL] + src[iR]);
        d[i + 1] = src[i + 1] * c - a * (src[iu + 1] + src[ib + 1] + src[iL + 1] + src[iR + 1]);
        d[i + 2] = src[i + 2] * c - a * (src[iu + 2] + src[ib + 2] + src[iL + 2] + src[iR + 2]);
      }
    }
  }

  function close() {
    if (!MAGV) return;
    var V = MAGV; MAGV = null; S = null;
    /* v1.38c: 쪽을 넘긴 직후 닫아도 320ms 디바운스를 기다리지 않고 지금 쪽을 확정한다. */
    clearTimeout(V.progT);
    try { V.flushProgress && V.flushProgress(); } catch (e) { }
    document.removeEventListener('keydown', V.onKey);
    window.removeEventListener('resize', V.onResize);
    window.removeEventListener('hashchange', V.onHash);
    document.removeEventListener('fullscreenchange', V.onFs);
    document.body.classList.remove('magv-open');
    V.el.remove();
    /* v1.38c: 뷰어를 닫은 즉시 자료실 카드의 이어보기·책갈피 숫자를 다시 그린다. */
    paintCardsProgress();
  }

  function open(id, startPage) {
    var m = magazineList().filter(function (x) { return x.id === id; })[0];
    if (!m) return false;
    close();

    var adj = store.adj();
    var mode = store.mode();
    var rot = store.rot();
    var bm = store.bookmarks()[m.id] || [];
    var prog = Number(store.progress()[m.id]) || 0;

    var el = document.createElement('div');
    el.className = 'magv' + (store.bg() === 'light' ? ' magv-light' : '');
    el.id = 'magv';
    el.style.setProperty('--mag-b', (adj.b / 100).toFixed(3));
    el.style.setProperty('--mag-c', (adj.c / 100).toFixed(3));
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', m.title + ' 뷰어');

    el.innerHTML =
      '<div class="magv-top">' +
        '<div class="magv-head"><span class="kicker">MAGAZINE READER</span><strong>' + esc(m.title) + '</strong><span class="magv-sub">' + esc(String(m.date).replace('-', '.')) + ' · ' + m.pages + 'P</span></div>' +
        '<div class="magv-tools">' +
          '<div class="magv-group">' +
            '<button type="button" class="magv-btn" data-v="prev" title="이전 페이지 (←)" aria-label="이전 페이지">◀</button>' +
            '<span class="magv-ind" id="magvInd">1 / ' + m.pages + '</span>' +
            '<button type="button" class="magv-btn" data-v="next" title="다음 페이지 (→)" aria-label="다음 페이지">▶</button>' +
          '</div>' +
          '<div class="magv-group magv-modes">' +
            '<button type="button" class="magv-btn" data-v="mode-one" id="magvModeOne" title="단면 보기">단면</button>' +
            '<button type="button" class="magv-btn" data-v="mode-two" id="magvModeTwo" title="양면 보기">양면</button>' +
            '<button type="button" class="magv-btn" data-v="mode-auto" id="magvModeAuto" title="화면에 맞춰 자동 (넓은 화면은 양면)">자동</button>' +
            '<button type="button" class="magv-btn" data-v="pair" id="magvPair" title="두 쪽 기준: 표지 단독(1 / 2-3) 과 1-2 펼침 전환">표지 단독</button>' +
          '</div>' +
          '<div class="magv-group">' +
            '<button type="button" class="magv-btn" data-v="zoomout" title="축소 (-)" aria-label="축소">−</button>' +
            '<button type="button" class="magv-btn" data-v="zoomreset" id="magvZoom" title="원래대로 (0)">100%</button>' +
            '<button type="button" class="magv-btn" data-v="zoomin" title="확대 (+)" aria-label="확대">＋</button>' +
          '</div>' +
          '<div class="magv-group">' +
            '<button type="button" class="magv-btn" data-v="adjust" id="magvAdjBtn" title="밝기·대비·선명도 (C)">보정</button>' +
            '<button type="button" class="magv-btn" data-v="rotate" id="magvRot" title="90도 회전 (R)">0°</button>' +
            '<button type="button" class="magv-btn" data-v="bg" id="magvBg" title="배경 밝게 / 어둡게">배경</button>' +
          '</div>' +
          '<div class="magv-group">' +
            '<button type="button" class="magv-btn" data-v="toc" id="magvToc" title="잡지 목차 (T)">목차</button>' +
            '<button type="button" class="magv-btn" data-v="thumbs" id="magvThumbs" title="쪽 목록 (G)">쪽 목록</button>' +
            '<button type="button" class="magv-btn" data-v="bookmark" id="magvBm" title="이 쪽 책갈피 (B)">☆</button>' +
            '<button type="button" class="magv-btn" data-v="bmlist" id="magvBmList" title="책갈피 목록">책갈피</button>' +
            '<button type="button" class="magv-btn" data-v="share" id="magvShare" title="현재 쪽 링크 복사">링크</button>' +
            '<button type="button" class="magv-btn" data-v="full" id="magvFull" title="전체화면 (F)">전체화면</button>' +
            '<button type="button" class="magv-btn magv-close" data-v="close" title="닫기 (Esc)">닫기 ✕</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="magv-stage" id="magvStage">' +
        '<div class="magv-spread" id="magvSpread">' +
          '<div class="magv-leaf"><canvas draggable="false"></canvas><div class="magv-load">불러오는 중…</div></div>' +
          '<div class="magv-leaf"><canvas draggable="false"></canvas><div class="magv-load">불러오는 중…</div></div>' +
        '</div>' +
        '<div class="magv-mini" id="magvMini" hidden aria-hidden="true"><canvas id="magvMiniCv"></canvas><i class="magv-mini-rect" id="magvMiniRect"></i></div>' +
        '<div class="magv-toast" id="magvToast" hidden><span id="magvToastText"></span><button type="button" class="magv-btn" id="magvToastAct" hidden></button><button type="button" class="magv-btn magv-toast-x" id="magvToastX" aria-label="알림 닫기">✕</button></div>' +
      '</div>' +
      '<div class="magv-foot">' +
        '<input type="range" id="magvRange" min="1" max="' + m.pages + '" value="1" step="1" aria-label="페이지 슬라이더">' +
        '<div class="magv-jump"><input type="number" id="magvJump" min="1" max="' + m.pages + '" value="1" inputmode="numeric" aria-label="페이지 번호"><span>/ ' + m.pages + '쪽</span><button type="button" class="magv-btn" data-v="jump">이동</button></div>' +
      '</div>' +
      '<div class="magv-hint"><span class="magv-hint-d">휠 또는 더블클릭으로 확대 · 확대 상태에서 드래그로 이동 · ←/→ 페이지 넘김 · C 보정 · T 목차 · G 쪽 목록</span><span class="magv-hint-t">좌우로 쓸어 넘겨 페이지 이동 · 확대하면 한 손가락으로 이동 · 두 번 탭 확대</span></div>' +
      /* 화면 보정 패널 */
      '<div class="magv-panel" id="magvAdj" hidden role="group" aria-label="화면 보정">' +
        '<div class="magv-panel-head"><strong>화면 보정</strong><button type="button" class="magv-btn" data-v="adjclose" aria-label="닫기">✕</button></div>' +
        '<label class="magv-slider"><span>밝기</span><input type="range" id="magvB" min="50" max="160" step="1" value="' + adj.b + '"><b id="magvBv">' + adj.b + '%</b></label>' +
        '<label class="magv-slider"><span>대비</span><input type="range" id="magvC" min="50" max="160" step="1" value="' + adj.c + '"><b id="magvCv">' + adj.c + '%</b></label>' +
        '<label class="magv-slider"><span>선명도</span><input type="range" id="magvS" min="0" max="100" step="1" value="' + adj.s + '"><b id="magvSv">' + adj.s + '</b></label>' +
        '<div class="magv-panel-foot"><button type="button" class="magv-btn" data-v="adjreset">초기화</button><span class="magv-note">원본 스캔에 가깝게 = 밝기 100 · 대비 100 · 선명도 0</span></div>' +
      '</div>' +
      /* 쪽 목록 */
      '<div class="magv-sheet" id="magvThumbSheet" hidden aria-label="쪽 목록">' +
        '<div class="magv-sheet-bar"><strong>쪽 목록</strong><span id="magvThumbNote">' + m.pages + '쪽</span><button type="button" class="magv-btn" data-v="sheetclose">닫기 ✕</button></div>' +
        '<div class="magv-thumb-scroll" id="magvThumbScroll"><div class="magv-thumb-grid" id="magvThumbGrid"></div></div>' +
      '</div>' +
      /* 목차 */
      '<div class="magv-sheet" id="magvTocSheet" hidden aria-label="잡지 목차">' +
        '<div class="magv-sheet-bar"><strong>목차</strong><span>' + esc(m.title) + '</span><button type="button" class="magv-btn" data-v="sheetclose">닫기 ✕</button></div>' +
        '<div class="magv-toc-scroll" id="magvTocList"></div>' +
      '</div>' +
      /* 책갈피 */
      '<div class="magv-sheet" id="magvBmSheet" hidden aria-label="책갈피">' +
        '<div class="magv-sheet-bar"><strong>책갈피</strong><span id="magvBmNote"></span><button type="button" class="magv-btn" data-v="sheetclose">닫기 ✕</button></div>' +
        '<div class="magv-toc-scroll" id="magvBmListBody"></div>' +
      '</div>';

    document.body.appendChild(el);
    document.body.classList.add('magv-open');

    var q = function (s) { return el.querySelector(s); };
    var V = {
      el: el, m: m, mode: mode, pair: store.pair(), rot: rot,
      page: clamp(Math.round(startPage || 1), 1, m.pages),
      zoom: 1, x: 0, y: 0, cache: new Map(), bm: bm.slice(),
      adj: { b: adj.b, c: adj.c, s: adj.s },
      sharpCache: new Map(), refreshRaf: 0, dpw: 0, dph: 0,
      leaves: Array.prototype.slice.call(el.querySelectorAll('.magv-leaf')),
      stage: q('#magvStage'), spread: q('#magvSpread'), ind: q('#magvInd'),
      range: q('#magvRange'), jump: q('#magvJump'), zoomBtn: q('#magvZoom'),
      adjBtn: q('#magvAdjBtn'), rotBtn: q('#magvRot'), bgBtn: q('#magvBg'),
      fsBtn: q('#magvFull'), bmBtn: q('#magvBm'), mini: q('#magvMini'),
      miniCv: q('#magvMiniCv'), miniRect: q('#magvMiniRect'),
      toast: q('#magvToast'), toastText: q('#magvToastText'),
      toastAct: q('#magvToastAct'), toastX: q('#magvToastX'),
      adjPanel: q('#magvAdj'), thumbSheet: q('#magvThumbSheet'), tocSheet: q('#magvTocSheet'), bmSheet: q('#magvBmSheet'),
      progT: 0, two: false
    };
    MAGV = V; S = V;

    V.flushProgress = function () { setProgress(m.id, V.page); };

    /* ── 보기 모드 ── */
    function autoTwo() {
      var w = V.stage.clientWidth, h = V.stage.clientHeight;
      return w >= 760 && w / Math.max(1, h) >= 1.05;
    }
    function resolveTwo() {
      if (V.mode === 'one') return false;
      if (V.mode === 'two') return true;
      return autoTwo();
    }
    function spreadPages() {
      if (!V.two) return [V.page];
      if (V.pair) { /* 1-2 / 3-4 … 표지부터 두 쪽씩 */
        var s0 = V.page - ((V.page - 1) % 2);
        var a0 = [s0];
        if (s0 + 1 <= V.m.pages) a0.push(s0 + 1);
        return a0;
      }
      if (V.page <= 1) return [1]; /* 표지 단독, 그 뒤 2-3 / 4-5 … */
      var s = 2 + Math.floor((V.page - 2) / 2) * 2;
      var a = [s];
      if (s + 1 <= V.m.pages) a.push(s + 1);
      return a;
    }

    /* ── 이미지 ── */
    function loadPage(n) {
      if (n < 1 || n > V.m.pages) return Promise.resolve(null);
      if (V.cache.has(n)) {
        var c = V.cache.get(n);
        if (c.complete && c.naturalWidth) return Promise.resolve(c);
        return new Promise(function (r) { c.onload = function () { r(c); }; c.onerror = function () { r(null); }; });
      }
      var im = new Image();
      im.decoding = 'async';
      V.cache.set(n, im);
      var p = new Promise(function (r) { im.onload = function () { r(im); }; im.onerror = function () { V.cache.delete(n); r(null); }; });
      im.src = magSrc(V.m, n);
      return p;
    }

    /* ── 크기·배치 ── */
    function fitSize() {
      var aw = Math.max(120, V.stage.clientWidth - 16), ah = Math.max(120, V.stage.clientHeight - 16);
      var odd = (V.rot % 180) !== 0;
      var bw = odd ? ah : aw, bh = odd ? aw : ah; /* 회전하면 가로·세로가 바뀐다 */
      var cols = spreadPages().length, aspect = V.m.width / V.m.height;
      var ph = bh, pw = ph * aspect;
      if (cols * pw > bw) { pw = bw / cols; ph = pw / aspect; }
      return { pw: pw, ph: ph, cols: cols };
    }
    function layout() {
      var f = fitSize(), z = V.zoom, cols = f.cols, gap = cols > 1 ? Math.round(10 * z) : 0;
      var dpw = Math.round(f.pw * z * 100) / 100, dph = Math.round(f.ph * z * 100) / 100;
      V.dpw = dpw; V.dph = dph;
      var pages = spreadPages(), totalW = cols * dpw + (cols > 1 ? gap * (cols - 1) : 0);
      V.spread.style.width = totalW + 'px'; V.spread.style.height = dph + 'px'; V.spread.style.gap = gap + 'px';
      V.leaves.forEach(function (leaf, i) {
        var page = pages[i] || 0, on = !!page;
        leaf.style.display = on ? 'block' : 'none';
        if (!on) return;
        leaf.style.width = dpw + 'px'; leaf.style.height = dph + 'px';
        drawLeaf(leaf, page, dpw, dph);
      });
      clampPan(); apply(); updateMini();
    }
    /* 원본 해상도에서 딱 한 번 언샤프한 캔버스를 돌려준다(페이지·강도별 캐시).
       화면 크기로는 drawImage가 고품질 축소/확대를 맡는다. */
    function sharpPage(page, img, s) {
      if (!(sharpA(s) > 0) || !img || !img.naturalWidth) return null;
      var w = img.naturalWidth, h = img.naturalHeight;
      var hit = V.sharpCache.get(page);
      if (hit && hit.s === s && hit.w === w && hit.h === h) return hit.cv;
      var cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      var g = cv.getContext('2d', { willReadFrequently: true });
      if (!g) return null;
      g.drawImage(img, 0, 0, w, h);
      try {
        var id = g.getImageData(0, 0, w, h);
        unsharp(id, s);
        g.putImageData(id, 0, 0);
      } catch (e) { return null; } /* 읽을 수 없는 캔버스(다른 출처)면 원본 그대로 */
      V.sharpCache.set(page, { s: s, cv: cv, w: w, h: h });
      if (V.sharpCache.size > 4) V.sharpCache.delete(V.sharpCache.keys().next().value);
      return cv;
    }
    /* 보이는 쪽을 지금 크기 그대로 다시 그린다(보정 슬라이더·강도 변경용) */
    function redrawPages() {
      if (V.refreshRaf) return;
      V.refreshRaf = requestAnimationFrame(function () {
        V.refreshRaf = 0;
        if (MAGV !== V || !(V.dpw > 0)) return;
        V.leaves.forEach(function (leaf) {
          var p = Number(leaf.dataset.page) || 0;
          if (!p || leaf.style.display === 'none') return;
          drawLeaf(leaf, p, V.dpw, V.dph);
        });
      });
    }
    function drawLeaf(leaf, page, pw, ph) {
      var cv = leaf.querySelector('canvas'), loader = leaf.querySelector('.magv-load');
      var dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      var mw = Math.max(1, V.m.width || 978), mh = Math.max(1, V.m.height || 1321);
      /* v1.38b: 버퍼는 100% 보기에서도 max(pw*dpr, 원본 크기) 이상 — 폰 DPR에서 픽셀이 깎이지 않게.
         상한은 원본의 2배(가로·세로 같은 배율로 줄여 비율 유지). */
      var cw0 = Math.max(pw * dpr, mw), ch0 = Math.max(ph * dpr, mh);
      var k = Math.min(1, (mw * 2) / cw0, (mh * 2) / ch0);
      var cw = Math.max(1, Math.round(cw0 * k)), ch = Math.max(1, Math.round(ch0 * k));
      leaf.dataset.page = String(page);
      cv.style.width = pw + 'px'; cv.style.height = ph + 'px';
      if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
      var img = V.cache.get(page), g = cv.getContext('2d');
      if (img && img.complete && img.naturalWidth) {
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.clearRect(0, 0, cw, ch);
        g.drawImage(sharpPage(page, img, V.adj.s) || img, 0, 0, cw, ch);
        loader.hidden = true;
      } else {
        g.fillStyle = '#0e1214'; g.fillRect(0, 0, cw, ch); loader.hidden = false;
        loadPage(page).then(function (im2) {
          if (im2 && leaf.dataset.page === String(page) && MAGV === V) drawLeaf(leaf, page, pw, ph);
        });
      }
    }
    function preload() {
      var pages = spreadPages(), first = pages[0], last = pages[pages.length - 1];
      for (var n = last + 1; n <= Math.min(V.m.pages, last + 4); n++) loadPage(n);
      for (var k = first - 1; k >= Math.max(1, first - 2); k--) loadPage(k);
      var keep = new Set();
      for (var j = Math.max(1, first - 4); j <= Math.min(V.m.pages, last + 8); j++) keep.add(j);
      V.cache.forEach(function (v, key) { if (!keep.has(key)) V.cache.delete(key); });
    }
    function apply() {
      V.spread.style.transform = 'translate3d(' + V.x.toFixed(2) + 'px,' + V.y.toFixed(2) + 'px,0)' + (V.rot ? ' rotate(' + V.rot + 'deg)' : '');
      V.zoomBtn.textContent = Math.round(V.zoom * 100) + '%';
      V.el.classList.toggle('zoomed', V.zoom > 1.02);
    }
    function displayed() {
      var W = V.spread.offsetWidth, H = V.spread.offsetHeight;
      return (V.rot % 180) ? { w: H, h: W } : { w: W, h: H };
    }
    function clampPan() {
      var d = displayed();
      var mx = Math.max(0, (d.w - V.stage.clientWidth) / 2), my = Math.max(0, (d.h - V.stage.clientHeight) / 2);
      V.x = clamp(V.x, -mx, mx); V.y = clamp(V.y, -my, my);
    }
    function settle() {
      if (V.settleT) clearTimeout(V.settleT);
      V.spread.classList.add('settling'); V.x = 0; V.y = 0; apply();
      V.settleT = setTimeout(function () { V.spread.classList.remove('settling'); V.settleT = 0; }, 280);
    }
    function setZoom(z, ax, ay) {
      var nz = clamp(Math.round(z * 100) / 100, 1, 4);
      if (Math.abs(nz - V.zoom) < 0.005) return;
      var r = V.stage.getBoundingClientRect();
      var sx = (ax === undefined || ax === null ? r.width / 2 : ax - r.left) - r.width / 2;
      var sy = (ay === undefined || ay === null ? r.height / 2 : ay - r.top) - r.height / 2;
      var un = (sx - V.x) / V.zoom, vn = (sy - V.y) / V.zoom;
      V.zoom = nz;
      if (nz === 1) { V.x = 0; V.y = 0; }
      else { V.x = sx - un * nz; V.y = sy - vn * nz; }
      clampPan(); apply(); schedule(); updateMini();
    }
    function schedule() {
      if (V.raf) return;
      V.raf = requestAnimationFrame(function () { V.raf = 0; layout(); });
    }

    /* ── 미니맵 ── */
    function updateMini() {
      var show = V.zoom > 1.02 && V.stage.clientWidth > 0;
      V.mini.hidden = !show;
      if (!show) return;
      var d = displayed(), sw = V.stage.clientWidth, sh = V.stage.clientHeight;
      var maxW = Math.min(132, Math.max(72, sw * 0.2)), maxH = Math.max(64, sh * 0.28);
      var s = Math.min(maxW / Math.max(1, d.w), maxH / Math.max(1, d.h));
      var fw = Math.max(40, Math.round(d.w * s)), fh = Math.max(40, Math.round(d.h * s));
      var cv = V.miniCv, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(fw * dpr) || cv.height !== Math.round(fh * dpr)) {
        cv.width = Math.round(fw * dpr); cv.height = Math.round(fh * dpr);
      }
      cv.style.width = fw + 'px'; cv.style.height = fh + 'px';
      var g = cv.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#0c1012'; g.fillRect(0, 0, fw, fh);
      var pages = spreadPages(), W = V.spread.offsetWidth, H = V.spread.offsetHeight;
      g.save(); g.translate(fw / 2, fh / 2); g.rotate(V.rot * Math.PI / 180); g.scale(s, s);
      var x0 = -W / 2;
      for (var i = 0; i < pages.length; i++) {
        var im = V.cache.get(pages[i]);
        var gap = pages.length > 1 ? Math.round(10 * V.zoom) : 0;
        var lw = (W - gap * (pages.length - 1)) / pages.length;
        if (im && im.complete && im.naturalWidth) {
          g.drawImage(im, x0 + i * (lw + gap), -H / 2, lw, H);
        } else {
          g.fillStyle = '#1a2226'; g.fillRect(x0 + i * (lw + gap), -H / 2, lw, H);
        }
      }
      g.restore();
      /* 현재 보이는 영역 */
      var left = (sw - d.w) / 2 + V.x, top = (sh - d.h) / 2 + V.y;
      var visL = Math.max(left, 0), visT = Math.max(top, 0);
      var visR = Math.min(left + d.w, sw), visB = Math.min(top + d.h, sh);
      V.miniRect.style.left = (visL * s) + 'px'; V.miniRect.style.top = (visT * s) + 'px';
      V.miniRect.style.width = Math.max(4, (visR - visL) * s) + 'px';
      V.miniRect.style.height = Math.max(4, (visB - visT) * s) + 'px';
      V.miniScale = s;
    }
    function miniJump(mx, my) {
      var s = V.miniScale || 1, d = displayed();
      var left = (V.stage.clientWidth - d.w) / 2, top = (V.stage.clientHeight - d.h) / 2;
      V.x = d.w / 2 - (mx / s - left);
      V.y = d.h / 2 - (my / s - top);
      clampPan(); apply(); updateMini();
    }

    /* ── 페이지 이동 ── */
    function render() {
      V.two = resolveTwo();
      var pages = spreadPages();
      V.page = pages[0];
      var label = pages.length > 1 ? pages[0] + '–' + pages[pages.length - 1] : String(pages[0]);
      V.ind.textContent = label + ' / ' + V.m.pages;
      V.range.value = String(V.page); V.jump.value = String(V.page);
      layout(); preload(); syncModeButtons(); syncBookmark(); markThumbs();
      scheduleProgress();
      if (window.history && history.replaceState && V.el.isConnected) { /* URL은 건드리지 않는다 */ }
    }
    function goTo(p, keep) {
      var np = clamp(Math.round(Number(p) || 1), 1, V.m.pages);
      V.page = np;
      if (!keep) { V.x = 0; V.y = 0; if (V.zoom !== 1) { V.zoom = 1; } }
      render();
    }
    function step(d) {
      var pages = spreadPages(), first = pages[0], last = pages[pages.length - 1];
      if (d > 0) { if (last >= V.m.pages) return; goTo(last + 1); }
      else { if (first <= 1) return; goTo(first - 1); }
    }
    function scheduleProgress() {
      clearTimeout(V.progT);
      V.progT = setTimeout(function () { setProgress(V.m.id, V.page); paintCardsProgress(); }, 320);
    }

    /* ── 모드 버튼 ── */
    function syncModeButtons() {
      var one = el.querySelector('#magvModeOne'), two = el.querySelector('#magvModeTwo'), auto = el.querySelector('#magvModeAuto');
      one.classList.toggle('on', V.mode === 'one');
      two.classList.toggle('on', V.mode === 'two');
      auto.classList.toggle('on', V.mode === 'auto');
      one.setAttribute('aria-pressed', String(V.mode === 'one'));
      two.setAttribute('aria-pressed', String(V.mode === 'two'));
      auto.setAttribute('aria-pressed', String(V.mode === 'auto'));
      var pb = el.querySelector('#magvPair');
      pb.textContent = V.pair ? '1-2 펼침' : '표지 단독';
      pb.classList.toggle('on', V.pair);
      pb.disabled = !V.two;
      pb.title = '두 쪽 기준: ' + (V.pair ? '1-2 / 3-4 처럼 표지부터 두 쪽씩' : '1(표지 단독) / 2-3 / 4-5');
      V.rotBtn.textContent = V.rot + '°';
      V.bgBtn.textContent = el.classList.contains('magv-light') ? '밝게' : '어둡게';
      V.bgBtn.classList.toggle('on', el.classList.contains('magv-light'));
      V.fsBtn.textContent = (document.fullscreenElement === el) ? '창 모드' : (el.classList.contains('magv-pseudo-fs') ? '창 모드' : '전체화면');
    }
    function setMode(mode) {
      V.mode = mode; lsSet(LS.mode, mode);
      render(); layout();
      if (mode === 'auto') toast(V.two ? '자동 — 이 화면에서는 양면으로 봅니다' : '자동 — 이 화면에서는 단면으로 봅니다');
    }
    function togglePair() {
      V.pair = !V.pair; lsSet(LS.pair, V.pair ? 'pair' : 'cover');
      V.x = 0; V.y = 0; render();
      if (V.pair) toast('두 쪽 기준 — 1-2 / 3-4 처럼 표지부터 두 쪽씩'); else toast('두 쪽 기준 — 1(표지 단독) / 2-3 / 4-5');
    }
    function rotate() {
      V.rot = (V.rot + 90) % 360; lsSet(LS.rot, String(V.rot));
      V.zoom = 1; V.x = 0; V.y = 0;
      apply(); layout(); syncModeButtons(); updateMini();
      toast('화면 ' + V.rot + '° 회전');
    }

    /* ── 화면 보정 ── */
    function applyAdjust(b, c, s, save) {
      el.style.setProperty('--mag-b', (b / 100).toFixed(3));
      el.style.setProperty('--mag-c', (c / 100).toFixed(3));
      if (!V.adj) V.adj = { b: b, c: c, s: s };
      V.adj.b = b; V.adj.c = c;
      if (V.adj.s !== s) { V.adj.s = s; redrawPages(); } /* 선명도는 캔버스 픽셀에 직접 적용 */
      if (save) { lsJsonSet(LS.adj, { b: b, c: c, s: s }); lsSet(LS.sharp, s > 0 ? 'on' : 'off'); }
      V.adjBtn.classList.toggle('on', b !== 100 || c !== 100 || s !== 0);
    }

    /* ── 전체 화면 ── */
    function toggleFull() {
      if (document.fullscreenElement) { (document.exitFullscreen || function () { }).call(document); return; }
      if (el.classList.contains('magv-pseudo-fs')) { el.classList.remove('magv-pseudo-fs'); syncModeButtons(); setTimeout(layout, 60); return; }
      var req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!req) { el.classList.add('magv-pseudo-fs'); syncModeButtons(); setTimeout(layout, 60); return; }
      var p;
      try { p = req.call(el); } catch (e) { p = null; }
      if (p && p.catch) p.catch(function () { el.classList.add('magv-pseudo-fs'); syncModeButtons(); setTimeout(layout, 60); });
      setTimeout(function () { if (document.fullscreenElement !== el && !el.classList.contains('magv-pseudo-fs')) { el.classList.add('magv-pseudo-fs'); syncModeButtons(); setTimeout(layout, 60); } }, 400);
    }

    /* ── 배경 ── */
    function toggleBg() {
      var light = !el.classList.contains('magv-light');
      el.classList.toggle('magv-light', light);
      lsSet(LS.bg, light ? 'light' : 'dark');
      syncModeButtons(); updateMini();
      if (V.thumbSheet.hidden === false) { }
    }

    /* ── 토스트 ── */
    function toast(text, actLabel, act) {
      V.toastText.textContent = text;
      V.toast.hidden = false;
      clearTimeout(V.toastT);
      if (actLabel && act) {
        V.toastAct.hidden = false; V.toastAct.textContent = actLabel;
        V.toastAct.onclick = function () { act(); V.toast.hidden = true; };
      } else { V.toastAct.hidden = true; V.toastAct.onclick = null; }
      V.toastT = setTimeout(function () { V.toast.hidden = true; }, 4200);
    }

    /* ── 책갈피 ── */
    function syncBookmark() {
      var has = V.bm.indexOf(V.page) >= 0;
      V.bmBtn.textContent = has ? '★' : '☆';
      V.bmBtn.classList.toggle('on', has);
      V.bmBtn.title = has ? '이 쪽 책갈피 해제 (B)' : '이 쪽 책갈피 (B)';
    }
    function toggleBookmark() {
      var i = V.bm.indexOf(V.page);
      if (i >= 0) { V.bm.splice(i, 1); toast(V.page + '쪽 책갈피를 지웠습니다'); }
      else { V.bm.push(V.page); V.bm.sort(function (a, b) { return a - b; }); toast(V.page + '쪽을 책갈피에 담았습니다', '목록', openBm); }
      var all = store.bookmarks(); all[V.m.id] = V.bm.slice(); setBookmarks(all);
      syncBookmark(); drawBmList();
      paintCardsProgress(); /* v1.38c: 담거나 지운 개수를 자료실 카드에 바로 반영 */
    }
    function drawBmList() {
      var body = el.querySelector('#magvBmListBody'), note = el.querySelector('#magvBmNote');
      note.textContent = V.bm.length ? V.bm.length + '쪽' : '';
      if (!V.bm.length) { body.innerHTML = '<p class="magv-empty">아직 담은 쪽이 없습니다.<br>보던 쪽에서 <b>☆</b> 를 누르면 여기에 쌓입니다.</p>'; return; }
      body.innerHTML = V.bm.map(function (p) {
        return '<div class="magv-row"><button type="button" class="magv-row-main" data-bmgo="' + p + '"><b>' + p + '쪽</b><span>바로 이동</span></button>' +
          '<button type="button" class="magv-btn magv-row-x" data-bmdel="' + p + '" aria-label="' + p + '쪽 책갈피 삭제">✕</button></div>';
      }).join('');
    }
    function openBm() { closeSheets(); drawBmList(); V.bmSheet.hidden = false; }

    /* ── 쪽 목록(썸네일) ── */
    var thumbObserver = null;
    function buildThumbs() {
      var grid = el.querySelector('#magvThumbGrid');
      if (grid.childElementCount) return;
      var html = [], frag = document.createDocumentFragment();
      for (var n = 1; n <= V.m.pages; n++) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'magv-thumb'; b.dataset.page = String(n);
        b.setAttribute('aria-label', n + '쪽 열기');
        b.innerHTML = '<span class="magv-thumb-ph"><img alt="" draggable="false" decoding="async" data-src="' + esc(magSrc(V.m, n)) + '"></span><b>' + (n === 1 ? '표지' : n) + '</b>';
        frag.appendChild(b);
      }
      grid.appendChild(frag);
      var scroller = el.querySelector('#magvThumbScroll');
      /* 지연 로딩 + 동시 요청 6장 제한: 254쪽을 한꺼번에 받지 않는다 */
      var queue = [], active = 0, MAX = 6;
      function pump() {
        while (active < MAX && queue.length) {
          var img = queue.shift();
          if (!img.isConnected || img.src || !img.dataset.src) continue;
          active++;
          (function (im) {
            im.addEventListener('load', function () { active--; pump(); }, { once: true });
            im.addEventListener('error', function () { active--; pump(); }, { once: true });
            im.src = im.dataset.src; im.removeAttribute('data-src');
          })(img);
        }
      }
      if ('IntersectionObserver' in window) {
        thumbObserver = new IntersectionObserver(function (rows) {
          rows.forEach(function (r) {
            if (!r.isIntersecting) return;
            thumbObserver.unobserve(r.target);
            queue.push(r.target);
          });
          pump();
        }, { root: scroller, rootMargin: '240px 0px' });
        Array.prototype.forEach.call(grid.querySelectorAll('img'), function (img) { thumbObserver.observe(img); });
      } else {
        queue.push.apply(queue, grid.querySelectorAll('img'));
        pump();
      }
      grid.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      grid.addEventListener('dragstart', function (e) { e.preventDefault(); });
    }
    function markThumbs() {
      var grid = el.querySelector('#magvThumbGrid');
      if (!grid || !grid.childElementCount) return;
      var pages = spreadPages();
      Array.prototype.forEach.call(grid.children, function (cell) {
        cell.classList.toggle('on', pages.indexOf(Number(cell.dataset.page)) >= 0);
      });
      var cur = grid.children[V.page - 1];
      if (cur && !V.thumbSheet.hidden) { }
    }
    function openThumbs() {
      closeSheets();
      buildThumbs();
      V.thumbSheet.hidden = false;
      markThumbs();
      var cur = el.querySelector('#magvThumbGrid').children[V.page - 1];
      if (cur) setTimeout(function () { cur.scrollIntoView({ block: 'center' }); }, 20);
    }

    /* ── 목차 ── */
    function openToc() {
      closeSheets();
      var list = TOC[V.m.id] || [];
      var body = el.querySelector('#magvTocList');
      if (!list.length) {
        body.innerHTML = '<p class="magv-empty">이 잡지는 목차를 아직 정리하지 않았습니다.</p>';
      } else {
        body.innerHTML = list.map(function (s) {
          return '<button type="button" class="magv-toc-row" data-tocgo="' + s.p + '"><b>' + s.p + '</b><span><i>' + esc(s.k) + '</i>' + esc(s.t) + '</span></button>';
        }).join('') + '<p class="magv-toc-note">각 섹션이 시작하는 지면을 한 장씩 확인해 정리했습니다. 눌러서 바로 이동합니다.</p>';
      }
      V.tocSheet.hidden = false;
    }

    function closeSheets() {
      V.thumbSheet.hidden = true; V.tocSheet.hidden = true; V.bmSheet.hidden = true; V.adjPanel.hidden = true;
    }

    /* ── 링크 복사 ── */
    function shareUrl() {
      var base = location.origin + location.pathname;
      return base + '?tab=materials&mag=' + encodeURIComponent(V.m.id) + '&page=' + V.page;
    }
    function copyLink() {
      var url = shareUrl();
      var done = function (ok) { toast(ok ? '현재 쪽 링크를 복사했습니다 — ' + V.page + '쪽' : '링크: ' + url, ok ? null : null); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { done(true); }, function () { fallbackCopy(url); });
      } else fallbackCopy(url);
    }
    function fallbackCopy(url) {
      try {
        var ta = document.createElement('textarea');
        ta.value = url; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        ta.remove(); toast(ok ? '현재 쪽 링크를 복사했습니다 — ' + V.page + '쪽' : '링크: ' + url);
      } catch (e) { toast('링크: ' + url); }
    }

    /* ── 이벤트 ── */
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-v]');
      if (b) {
        var v = b.dataset.v;
        if (v === 'prev') step(-1);
        else if (v === 'next') step(1);
        else if (v === 'mode-one') setMode('one');
        else if (v === 'mode-two') setMode('two');
        else if (v === 'mode-auto') setMode('auto');
        else if (v === 'pair') togglePair();
        else if (v === 'zoomin') setZoom(V.zoom + 0.25);
        else if (v === 'zoomout') setZoom(V.zoom - 0.25);
        else if (v === 'zoomreset') setZoom(1);
        else if (v === 'adjust') { var openNow = V.adjPanel.hidden; closeSheets(); V.adjPanel.hidden = !openNow; V.adjBtn.classList.toggle('on', !openNow || V.adjBtn.classList.contains('on')); }
        else if (v === 'adjclose') V.adjPanel.hidden = true;
        else if (v === 'adjreset') {
          el.querySelector('#magvB').value = 100; el.querySelector('#magvC').value = 100; el.querySelector('#magvS').value = 0;
          el.querySelector('#magvBv').textContent = '100%'; el.querySelector('#magvCv').textContent = '100%'; el.querySelector('#magvSv').textContent = '0';
          applyAdjust(100, 100, 0, true);
        }
        else if (v === 'rotate') rotate();
        else if (v === 'bg') toggleBg();
        else if (v === 'toc') openToc();
        else if (v === 'thumbs') openThumbs();
        else if (v === 'bookmark') toggleBookmark();
        else if (v === 'bmlist') openBm();
        else if (v === 'share') copyLink();
        else if (v === 'full') toggleFull();
        else if (v === 'close') close();
        else if (v === 'jump') goTo(V.jump.value);
        else if (v === 'sheetclose') closeSheets();
        return;
      }
      var t = e.target.closest('[data-tocgo]');
      if (t) { closeSheets(); goTo(t.dataset.tocgo); return; }
      var g = e.target.closest('[data-bmgo]');
      if (g) { closeSheets(); goTo(g.dataset.bmgo); return; }
      var x = e.target.closest('[data-bmdel]');
      if (x) {
        var p = Number(x.dataset.bmdel), i = V.bm.indexOf(p);
        if (i >= 0) V.bm.splice(i, 1);
        var all = store.bookmarks(); all[V.m.id] = V.bm.slice(); setBookmarks(all);
        syncBookmark(); drawBmList(); paintCardsProgress(); /* v1.38c: 목록에서 지운 개수도 카드에 바로 반영 */
        return;
      }
      var cell = e.target.closest('.magv-thumb');
      if (cell) { closeSheets(); goTo(cell.dataset.page); return; }
      /* 패널 바깥 클릭 시 보정 패널 닫기 */
      if (!V.adjPanel.hidden && !e.target.closest('#magvAdj') && !e.target.closest('#magvAdjBtn')) V.adjPanel.hidden = true;
    });

    ['input'].forEach(function () { }); /* noop */
    el.querySelector('#magvB').addEventListener('input', function (e) {
      el.querySelector('#magvBv').textContent = e.target.value + '%';
      applyAdjust(Number(e.target.value), Number(el.querySelector('#magvC').value), Number(el.querySelector('#magvS').value), true);
    });
    el.querySelector('#magvC').addEventListener('input', function (e) {
      el.querySelector('#magvCv').textContent = e.target.value + '%';
      applyAdjust(Number(el.querySelector('#magvB').value), Number(e.target.value), Number(el.querySelector('#magvS').value), true);
    });
    el.querySelector('#magvS').addEventListener('input', function (e) {
      el.querySelector('#magvSv').textContent = e.target.value;
      applyAdjust(Number(el.querySelector('#magvB').value), Number(el.querySelector('#magvC').value), Number(e.target.value), true);
    });
    V.range.addEventListener('input', function (e) { goTo(e.target.value, true); });
    V.jump.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); goTo(V.jump.value); } });

    /* 미니맵 클릭·드래그 */
    var miniDrag = null;
    function miniPos(e) {
      var r = V.miniCv.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    V.mini.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation();
      miniDrag = true;
      try { V.mini.setPointerCapture(e.pointerId); } catch (err) { }
      var p = miniPos(e); miniJump(p.x, p.y);
    });
    V.mini.addEventListener('pointermove', function (e) {
      if (!miniDrag) return;
      e.preventDefault();
      var p = miniPos(e); miniJump(p.x, p.y);
    });
    ['pointerup', 'pointercancel'].forEach(function (t) {
      V.mini.addEventListener(t, function () { miniDrag = null; });
    });

    /* 열람 정책: 우클릭·드래그·선택 방지 */
    ['contextmenu', 'dragstart', 'selectstart'].forEach(function (t) { el.addEventListener(t, function (e) { e.preventDefault(); }); });

    /* 확대·이동·스와이프 */
    var stage = V.stage, drag = null, pinch = null, lastTap = 0;
    var pts = new Map();
    var SWIPE_MIN = 45, SWIPE_FLICK = 26, SWIPE_SPEED = 0.5, SWIPE_DOM = 1.15;
    function isSwipe(d) { var ms = performance.now() - d.t; return Math.abs(d.dx) >= SWIPE_MIN || (Math.abs(d.dx) >= SWIPE_FLICK && Math.abs(d.dx) / Math.max(1, ms) >= SWIPE_SPEED); }
    stage.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      /* 알림·미니맵 위에서는 포인터 캡처를 걸지 않는다(버튼 클릭이 살아 있어야 한다) */
      if (e.target.closest('.magv-toast, .magv-mini')) return;
      try { stage.setPointerCapture(e.pointerId); } catch (err) { }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) {
        if (V.settleT) { clearTimeout(V.settleT); V.settleT = 0; }
        V.spread.classList.remove('settling');
        drag = { x: e.clientX, y: e.clientY, ox: V.x, oy: V.y, moved: 0, dx: 0, dy: 0, touch: e.pointerType === 'touch', t: performance.now(), swipe: false };
        stage.classList.add('grabbing');
      } else if (pts.size === 2) {
        if (drag && drag.touch && V.zoom <= 1.02) settle();
        var a = Array.from(pts.values())[0], b = Array.from(pts.values())[1];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: V.zoom };
        drag = null;
      }
    });
    stage.addEventListener('pointermove', function (e) {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        var a = Array.from(pts.values())[0], b = Array.from(pts.values())[1];
        var d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch.d > 10) setZoom(pinch.z * d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
        return;
      }
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.dx = dx; drag.dy = dy; drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
      if (V.zoom > 1.02) {
        drag.swipe = false; V.x = drag.ox + dx; V.y = drag.oy + dy; clampPan(); apply(); updateMini(); return;
      }
      if (!drag.touch) return;
      if (!drag.swipe && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * SWIPE_DOM) drag.swipe = true;
      if (!drag.swipe) { V.x = 0; V.y = 0; apply(); return; }
      V.x = clamp(dx * 0.3, -72, 72); V.y = clamp(dy * 0.12, -40, 40); apply();
    });
    var endPointer = function (e) {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 0) {
        var d = drag; drag = null; stage.classList.remove('grabbing');
        if (d && d.touch && V.zoom <= 1.02 && d.swipe) {
          if (d.dx < 0 && isSwipe(d)) { settle(); step(1); return; }
          if (d.dx > 0 && isSwipe(d)) { settle(); step(-1); return; }
          settle(); return;
        }
        if (d && d.moved < 8 && e.pointerType === 'touch') {
          var now = Date.now();
          if (now - lastTap < 320) { setZoom(V.zoom > 1 ? 1 : 2); lastTap = 0; } else lastTap = now;
        }
      }
    };
    stage.addEventListener('pointerup', endPointer); stage.addEventListener('pointercancel', endPointer);
    stage.addEventListener('wheel', function (e) {
      if (!V.adjPanel.hidden && e.target.closest('#magvAdj')) return;
      e.preventDefault();
      var st = e.ctrlKey ? 0.08 : 0.15;
      setZoom(V.zoom + (e.deltaY < 0 ? st : -st), e.clientX, e.clientY);
    }, { passive: false });
    stage.addEventListener('dblclick', function (e) { e.preventDefault(); setZoom(V.zoom > 1.01 ? 1 : 2, e.clientX, e.clientY); });

    /* 키보드 */
    V.onKey = function (e) {
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') { t.blur(); }
        return;
      }
      var k = e.key;
      if (k === 'Escape') {
        if (!V.thumbSheet.hidden || !V.tocSheet.hidden || !V.bmSheet.hidden || !V.adjPanel.hidden) { closeSheets(); return; }
        if (document.fullscreenElement) { document.exitFullscreen(); return; }
        if (el.classList.contains('magv-pseudo-fs')) { el.classList.remove('magv-pseudo-fs'); syncModeButtons(); return; }
        close(); return;
      }
      if (k === 'ArrowRight' || k === 'PageDown' || k === ' ') { e.preventDefault(); step(1); return; }
      if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); step(-1); return; }
      if (k === 'Home') { e.preventDefault(); goTo(1); return; }
      if (k === 'End') { e.preventDefault(); goTo(V.m.pages); return; }
      if (k === '+' || k === '=') { e.preventDefault(); setZoom(V.zoom + 0.25); return; }
      if (k === '-' || k === '_') { e.preventDefault(); setZoom(V.zoom - 0.25); return; }
      if (k === '0') { setZoom(1); return; }
      if (k === 'b' || k === 'B') { toggleBookmark(); return; }
      if (k === 'c' || k === 'C') { var openNow = V.adjPanel.hidden; closeSheets(); V.adjPanel.hidden = !openNow; return; }
      if (k === 't' || k === 'T') { openToc(); return; }
      if (k === 'g' || k === 'G') { openThumbs(); return; }
      if (k === 'r' || k === 'R') { rotate(); return; }
      if (k === 's' || k === 'S') { toggleBg(); return; }
      if (k === 'f' || k === 'F') { toggleFull(); }
    };
    V.onFs = function () { syncModeButtons(); setTimeout(layout, 120); };
    V.onResize = function () {
      /* 자동 모드: 화면 폭이 바뀌면 단면↔양면을 다시 판단한다 */
      var was = V.two, now = resolveTwo();
      if (now !== was) { V.x = 0; V.y = 0; render(); return; }
      schedule(); syncModeButtons();
    };
    V.onHash = function () { close(); };

    document.addEventListener('keydown', V.onKey);
    window.addEventListener('resize', V.onResize);
    window.addEventListener('hashchange', V.onHash);
    document.addEventListener('fullscreenchange', V.onFs);

    V.toastX.onclick = function () { V.toast.hidden = true; };

    applyAdjust(adj.b, adj.c, adj.s, false);
    syncModeButtons();

    /* 이어보기: 지정된 쪽이 없으면 마지막으로 보던 쪽으로 */
    var resume = 0;
    if (!startPage && prog > 1) resume = prog;
    if (resume) V.page = clamp(resume, 1, V.m.pages);

    render();

    if (resume) {
      setTimeout(function () {
        toast('마지막으로 보던 ' + resume + '쪽에서 이어봅니다', '처음부터', function () { goTo(1); });
      }, 220);
    }
    return true;
  }

  /* ── 자료실 카드에 이어보기 표시 ── */
  function paintCardsProgress() {
    var grid = document.querySelector('#mtabMag');
    if (!grid) return;
    var prog = store.progress(), bms = store.bookmarks();
    Array.prototype.forEach.call(grid.querySelectorAll('[data-mag-open]'), function (b) {
      var id = b.dataset.magOpen, p = Number(prog[id]) || 0, n = (bms[id] || []).length;
      var host = b.parentElement;
      var note = host && host.querySelector('.magv-progress-note');
      if (!p && !n) { if (note) note.remove(); return; }
      if (!note && host) {
        note = document.createElement('span');
        note.className = 'magv-progress-note';
        host.appendChild(note);
      }
      if (note) note.textContent = (p > 1 ? '이어보기 ' + p + '쪽' : '') + (p > 1 && n ? ' · ' : '') + (n ? '책갈피 ' + n : '');
    });
  }
  function decorateRetry() {
    paintCardsProgress();
    setTimeout(paintCardsProgress, 120);
    setTimeout(paintCardsProgress, 500);
  }
  window.addEventListener('hashchange', decorateRetry);
  document.addEventListener('DOMContentLoaded', decorateRetry);
  setTimeout(decorateRetry, 800);

  /* ── URL 직접 진입: ?tab=materials&mag=…&page=… ── */
  function fromQuery() {
    var sp;
    try { sp = new URLSearchParams(location.search); } catch (e) { return; }
    var mag = sp.get('mag'), page = Number(sp.get('page')) || 0;
    if (!mag) return;
    var known = magazineList().filter(function (x) { return x.id === mag; }).length > 0;
    if (!known) return;
    if (location.hash !== '#materials') { location.hash = 'materials'; }
    var tries = 0;
    (function wait() {
      if (MAGV) return;
      var card = document.querySelector('[data-mag-open]');
      if (card || tries > 40) {
        if (typeof window.openMagazine === 'function') window.openMagazine(mag, page || undefined);
        return;
      }
      tries++;
      setTimeout(wait, 120);
    })();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fromQuery);
  else fromQuery();

  window.PAMagV = {
    open: open, close: close,
    isOpen: function () { return !!MAGV; },
    toc: TOC,
    current: function () { return S ? { id: S.m.id, page: S.page, mode: S.mode, pair: S.pair, rot: S.rot, zoom: S.zoom } : null; }
  };
})();
