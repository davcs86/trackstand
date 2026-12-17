-- Instants are unix seconds. Protobuf columns hold the trackstand.v1 message named beside them.
CREATE TABLE rides (
	id              TEXT PRIMARY KEY,
	user_id         TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	kind            TEXT NOT NULL CHECK (kind IN ('static', 'route')),
	name            TEXT NOT NULL DEFAULT '',
	started_at      INTEGER NOT NULL,
	ended_at        INTEGER,
	status          TEXT NOT NULL CHECK (status IN ('recording', 'finished')),
	-- RideSettings: wheel circumference and zone floors the ride was recorded under.
	settings        BLOB NOT NULL,
	-- Set by FinishRide.
	chunk_count     INTEGER,
	-- When the server learned the ride finished (FinishRide or EndLive); links end 15 minutes later.
	finish_known_at INTEGER,
	-- The summary, written at finish: the summed figures as columns for the totals, all of it as RideSummary.
	distance_m      REAL,
	elapsed_s       INTEGER,
	moving_s        INTEGER,
	summary         BLOB,
	created_at      INTEGER NOT NULL
) STRICT;
CREATE INDEX rides_user_started ON rides (user_id, started_at DESC, id);

CREATE TABLE ride_chunks (
	ride_id      TEXT NOT NULL REFERENCES rides (id) ON DELETE CASCADE,
	seq          INTEGER NOT NULL CHECK (seq >= 0),
	-- Milliseconds since the ride's started_at of the chunk's first and last sample.
	first_t      INTEGER NOT NULL,
	last_t       INTEGER NOT NULL,
	sample_count INTEGER NOT NULL CHECK (sample_count BETWEEN 1 AND 60),
	-- The samples as protobuf, zstd-compressed.
	payload      BLOB NOT NULL,
	-- SHA-256 of the samples' canonical encoding: a resent chunk with the same content succeeds.
	content_hash BLOB NOT NULL,
	PRIMARY KEY (ride_id, seq)
) STRICT;

CREATE TABLE profiles (
	user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
	-- Profile.
	profile    BLOB NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE shares (
	id            TEXT PRIMARY KEY,
	ride_id       TEXT NOT NULL REFERENCES rides (id) ON DELETE CASCADE,
	user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	-- SHA-256 of the token; the token itself is never stored.
	token_hash    BLOB NOT NULL UNIQUE,
	with_location INTEGER NOT NULL CHECK (with_location IN (0, 1)),
	created_at    INTEGER NOT NULL,
	expires_at    INTEGER NOT NULL,
	revoked_at    INTEGER
) STRICT;
CREATE INDEX shares_ride ON shares (ride_id);

CREATE TABLE live (
	ride_id    TEXT PRIMARY KEY REFERENCES rides (id) ON DELETE CASCADE,
	updated_at INTEGER NOT NULL,
	-- Snapshot.
	snapshot   BLOB NOT NULL
) STRICT;
