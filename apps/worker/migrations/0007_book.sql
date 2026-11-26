-- 문제집의 "안 푼 것만"(설계 문서 17장): 한 기기가 끝낸 문제를 찾는다
CREATE INDEX runs_player ON runs (player_id, puzzle_id) WHERE finished_at IS NOT NULL;
