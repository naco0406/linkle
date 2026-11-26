-- 카카오 로그인(설계 문서 18장). 로그인은 auth.naco.im 허브에 OIDC로 붙고, 링클은 (iss, sub, idp)만 둔다.
-- 한 플레이어에 로그인 하나. 같은 로그인은 한 플레이어에만 이어진다
CREATE TABLE identities (
  iss        TEXT NOT NULL,
  sub        TEXT NOT NULL,
  idp        TEXT NOT NULL,
  player_id  TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (iss, sub)
);

-- 로그인 도중의 요청(10분). 결과는 콜백이 result 에 적고, 기기가 물어서 받아 간다(18.2)
CREATE TABLE auth_states (
  state            TEXT PRIMARY KEY,
  player_id        TEXT NOT NULL,
  poll_secret_hash TEXT NOT NULL,
  nonce            TEXT NOT NULL,
  code_verifier    TEXT NOT NULL,
  result           TEXT,
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL
);
CREATE INDEX auth_states_expires ON auth_states (expires_at);

-- 합친 플레이어는 지우지 않고 어디로 합쳤는지 적는다. 늦게 오는 요청(다른 탭, 보내지 못한 완료)이 따라간다(18.4)
ALTER TABLE players ADD COLUMN merged_into TEXT;
