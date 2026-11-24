# 精简技能目录

仅适用于 DeepSeek Harness `0.2.2-rc.5`。本包用该版本随附的标准预设完整替换 `preset-standard` 的 `config`，只把 `tool-skill.config.catalogDescriptionMaxLength` 从默认的 500 改为 120 字符。只截短发给模型的技能简介；技能名称、按需加载的完整说明、标准预设的原有工具及其他预设不变。补丁生效后，新建并选择标准预设的会话才使用新上限；已启动的会话继续使用原预设版本。

## 补丁优先级

DSH 按 profile 中的 bundle 顺序应用补丁，再应用 profile 自己的 `cordis.patch.yml`、DSH 主目录的 `cordis.patch.yml` 和启动时的叠加补丁（例如 `--patch`）。对同一行的 `config`，最后一层完整替换前一层，不做深度合并。这个包需要在提供 `preset-standard` 的内置 bundle 之后生效：它可能覆盖较早 bundle 对标准预设的修改；如果较晚一层已重写该预设的 `config`，则较晚一层获胜，120 字符上限可能不生效。

## 已定制的 profile

不要启用这个替换包。先备份现有配置，然后在实际生效的自定义标准预设中，只把 `config.plugins` 下 `id: tool-skill` 项的 `config.catalogDescriptionMaxLength` 设为 `120`，保留其余字段和插件。如果只想在部分新会话使用 120 字符上限，也可从现有预设复制出一个不同 ID 的独立预设，在副本中设置上限，再在新会话中选择它。不要用本包的整段预设覆盖自定义配置。

对于未定制的标准预设，禁用或卸载本包后，新会话会重新沿用其余配置层。升级 Harness 时不要强行豁免版本限制；先对照新版随附的标准预设，再重建补丁并更新精确版本约束。

上游预设来自 `@deepseek-ai/dsh-web-app/presets/standard.patch.yml`。随包保留原始 [MIT 许可证](LICENSE)（`@deepseek-ai/dsh-web-app` 与 `@deepseek-ai/dsh-agent-preset` 随附的许可文本相同）。
