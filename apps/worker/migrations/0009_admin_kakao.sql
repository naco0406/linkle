-- 관리자 화면에 카카오로 들어가기(설계 문서 18.13). 이메일은 허브가 주지 않으므로 링클 전용 번호(iss, sub)로 관리자를 정한다.
-- 비밀번호로 들어온 관리자가 "내 카카오 등록"을 누르면 그 로그인이 여기에 들어간다
CREATE TABLE admin_identities (
  iss        TEXT NOT NULL,
  sub        TEXT NOT NULL,
  idp        TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (iss, sub)
);

-- 로그인 도중의 요청이 무엇을 위한 것인지: player(기록 지키기, 결과를 물어서 받는다) | admin-login | admin-link(같은 창에서 돌아온다)
ALTER TABLE auth_states ADD COLUMN purpose TEXT NOT NULL DEFAULT 'player';
