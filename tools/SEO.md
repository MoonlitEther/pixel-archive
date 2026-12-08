# 검색 노출 운영

원본은 `posts/posts.json`입니다. 신규 글 등록 또는 수정 후 저장소 루트에서 `node tools/build-seo.cjs`를 실행하고 생성된 articles/, sitemap.xml, rss.xml 및 원본 JSON을 함께 커밋합니다. 삭제된 글의 articles/<id>/ 폴더는 별도로 삭제합니다. 기존 해시 주소와 메인 화면은 유지됩니다. 별도 Actions 워크플로는 추가하지 않았습니다. 사이트맵은 https://moonlitether.github.io/pixel-archive/sitemap.xml 입니다. 검색엔진 소유확인 및 제출은 계정별로 진행합니다.
