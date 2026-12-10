package com.landray.skillhub.domain.model;

import java.util.List;
import java.util.Map;

public enum PackageKind {
    SKILL(List.of()),
    CLAUDE_PLUGIN(List.of(ClientCode.CLAUDE)),
    CODEX_PLUGIN(List.of(ClientCode.CODEX)),
    DUAL_PLUGIN(List.of(ClientCode.CLAUDE, ClientCode.CODEX));

    public static final String CLAUDE_MANIFEST = ".claude-plugin/plugin.json";
    public static final String CODEX_MANIFEST = ".codex-plugin/plugin.json";

    private final List<ClientCode> pluginClients;

    PackageKind(List<ClientCode> pluginClients) {
        this.pluginClients = pluginClients;
    }

    public static PackageKind detect(Map<String, byte[]> files, String prefix) {
        boolean claude = files.containsKey(prefix + CLAUDE_MANIFEST);
        boolean codex = files.containsKey(prefix + CODEX_MANIFEST);
        if (claude && codex) {
            return DUAL_PLUGIN;
        }
        if (claude) {
            return CLAUDE_PLUGIN;
        }
        return codex ? CODEX_PLUGIN : SKILL;
    }

    public List<String> pluginClientCodes() {
        return pluginClients.stream().map(ClientCode::apiCode).toList();
    }

    public List<ClientCode> pluginClients() {
        return pluginClients;
    }
}
