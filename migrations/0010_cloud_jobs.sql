-- No image, URL or request body is retained.
CREATE TABLE IF NOT EXISTS cloud_jobs (
 email TEXT NOT NULL, token TEXT NOT NULL, prediction TEXT, period TEXT NOT NULL,
 state TEXT NOT NULL, started INTEGER NOT NULL, PRIMARY KEY(email,token)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_cloud ON cloud_jobs(email) WHERE state='pending';
CREATE INDEX IF NOT EXISTS cloud_usage ON cloud_jobs(email,period,state);
