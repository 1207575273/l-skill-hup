package com.landray.skillhub.domain.service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.landray.skillhub.domain.exception.SkillPackageInvalidException;
import com.landray.skillhub.domain.model.ClientCode;
import com.landray.skillhub.domain.model.PackageKind;
import com.landray.skillhub.domain.model.SkillName;

public final class PluginPackage {

    public static final String CLAUDE_MARKETPLACE = ".claude-plugin/marketplace.json";
    public static final String CODEX_MARKETPLACE = ".agents/plugins/marketplace.json";

    private PluginPackage() {}

    public interface Json {
        Map<String, Object> read(byte[] bytes);

        byte[] write(Map<String, ?> value);
    }

    public record Metadata(String name, String description) {}

    public static Metadata metadata(Map<String, byte[]> files, PackageKind kind, Json json) {
        String name = null;
        String description = null;
        for (ClientCode client : kind.pluginClients()) {
            String path = manifestPath(client);
            Map<String, Object> manifest = json.read(files.get(path));
            if (!(manifest.get("name") instanceof String declaredName) || declaredName.length() > 50) {
                throw invalid(path + " 必须声明不超过 50 个字符的插件 name");
            }
            new SkillName(declaredName);
            if (name != null && !name.equals(declaredName)) {
                throw invalid("Claude Code 和 Codex 的插件清单必须使用相同的 name");
            }
            name = declaredName;
            Object value = manifest.get("description");
            if (value != null && (!(value instanceof String text) || text.length() > 1024)) {
                throw invalid(path + " 的 description 必须是最多 1024 个字符的字符串");
            }
            if (description == null && value instanceof String text && !text.isBlank()) {
                description = text.strip();
            }
        }
        return new Metadata(name, description == null ? name : description);
    }

    public static void prepareMarketplace(
            Map<String, byte[]> files, PackageKind kind, String name, String version, Json json) {
        for (ClientCode client : kind.pluginClients()) {
            String path = manifestPath(client);
            Map<String, Object> manifest = new LinkedHashMap<>(json.read(files.get(path)));
            manifest.put("name", name);
            manifest.put("version", version);
            files.put(path, json.write(manifest));

            Map<String, Object> plugin = new LinkedHashMap<>();
            plugin.put("name", name);
            Map<String, Object> marketplace = new LinkedHashMap<>();
            marketplace.put("name", "skillhub-" + name);
            marketplace.put("plugins", List.of(plugin));
            if (client == ClientCode.CLAUDE) {
                marketplace.put("owner", Map.of("name", "Skill Hub"));
                plugin.put("source", "./");
                files.put(CLAUDE_MARKETPLACE, json.write(marketplace));
            } else {
                plugin.put("source", Map.of("source", "local", "path", "./"));
                plugin.put("policy", Map.of("installation", "AVAILABLE", "authentication", "ON_INSTALL"));
                files.put(CODEX_MARKETPLACE, json.write(marketplace));
            }
        }
    }

    private static String manifestPath(ClientCode client) {
        return client == ClientCode.CLAUDE ? PackageKind.CLAUDE_MANIFEST : PackageKind.CODEX_MANIFEST;
    }

    public static SkillPackageInvalidException invalid(String message) {
        return new SkillPackageInvalidException("PLUGIN_MANIFEST_INVALID", message);
    }
}
