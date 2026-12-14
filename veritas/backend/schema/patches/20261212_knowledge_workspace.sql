-- Base de connaissances « espace de travail » (façon Outline) :
-- documents imbriqués, Markdown, édition collaborative (Yjs), fils de commentaires,
-- favoris et vues par agent, collections colorées.

ALTER TABLE v_b_knowledge_articles
  ADD COLUMN IF NOT EXISTS parent_id UUID NULL,
  ADD COLUMN IF NOT EXISTS content_markdown TEXT NULL,
  ADD COLUMN IF NOT EXISTS full_width BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_template BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'v_b_knowledge_articles_parent_fk'
  ) THEN
    ALTER TABLE v_b_knowledge_articles
      ADD CONSTRAINT v_b_knowledge_articles_parent_fk
      FOREIGN KEY (parent_id) REFERENCES v_b_knowledge_articles(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_v_b_knowledge_articles_parent
  ON v_b_knowledge_articles (parent_id, sort_order);

ALTER TABLE v_b_knowledge_folders
  ADD COLUMN IF NOT EXISTS color VARCHAR(16) NULL,
  ADD COLUMN IF NOT EXISTS description TEXT NULL;

-- État Yjs fusionné de chaque document (source de vérité de l'édition simultanée).
CREATE TABLE IF NOT EXISTS v_b_knowledge_doc_collab (
  article_id UUID PRIMARY KEY REFERENCES v_b_knowledge_articles(id) ON DELETE CASCADE,
  state BYTEA NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Discussions internes entre agents (fils, ancrage optionnel dans le texte).
CREATE TABLE IF NOT EXISTS v_b_knowledge_doc_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id UUID NOT NULL REFERENCES v_b_knowledge_articles(id) ON DELETE CASCADE,
  parent_id UUID NULL REFERENCES v_b_knowledge_doc_threads(id) ON DELETE CASCADE,
  author_user_id UUID NULL REFERENCES v_b_users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  anchor_text TEXT NULL,
  resolved_at TIMESTAMPTZ NULL,
  resolved_by_user_id UUID NULL REFERENCES v_b_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_v_b_knowledge_doc_threads_article
  ON v_b_knowledge_doc_threads (article_id, created_at);

CREATE TABLE IF NOT EXISTS v_b_knowledge_doc_stars (
  article_id UUID NOT NULL REFERENCES v_b_knowledge_articles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES v_b_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (article_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_v_b_knowledge_doc_stars_user
  ON v_b_knowledge_doc_stars (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS v_b_knowledge_doc_views (
  article_id UUID NOT NULL REFERENCES v_b_knowledge_articles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES v_b_users(id) ON DELETE CASCADE,
  first_viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  view_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (article_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_v_b_knowledge_doc_views_user
  ON v_b_knowledge_doc_views (user_id, last_viewed_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_knowledge_doc_collab TO veritas_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_knowledge_doc_threads TO veritas_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_knowledge_doc_stars TO veritas_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_knowledge_doc_views TO veritas_user;
