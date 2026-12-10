package com.landray.skillhub.infrastructure.storage;

import java.util.Map;

import org.springframework.stereotype.Component;

import com.landray.skillhub.domain.service.PluginPackage;

import tools.jackson.core.JacksonException;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

@Component
public final class PluginPackageJson implements PluginPackage.Json {

    private static final JsonMapper JSON = JsonMapper.builder()
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build();

    @Override
    public Map<String, Object> read(byte[] bytes) {
        try {
            Map<String, Object> manifest = JSON.readValue(bytes, new TypeReference<>() {});
            if (manifest != null) {
                return manifest;
            }
        } catch (JacksonException ex) {
            throw PluginPackage.invalid("插件清单必须是合法的 JSON 对象");
        }
        throw PluginPackage.invalid("插件清单必须是合法的 JSON 对象");
    }

    @Override
    public byte[] write(Map<String, ?> value) {
        return JSON.writeValueAsBytes(value);
    }
}
