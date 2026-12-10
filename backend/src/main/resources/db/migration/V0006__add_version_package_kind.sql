ALTER TABLE skill_version
    ADD COLUMN package_kind VARCHAR(16) NOT NULL DEFAULT 'SKILL',
    ADD CONSTRAINT ck_skill_version_package_kind
        CHECK (package_kind IN ('SKILL', 'CLAUDE_PLUGIN', 'CODEX_PLUGIN', 'DUAL_PLUGIN'));
