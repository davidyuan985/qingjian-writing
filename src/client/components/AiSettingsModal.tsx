import React, { useEffect, useState } from 'react';
import { X, Loader2, CheckCircle2, AlertCircle, KeyRound, ShieldCheck, Plus, Trash2 } from 'lucide-react';
import type { AiConfigDto, AiModelProfileDto } from '../../shared/types';
import { api } from '../lib/api';

interface AiSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (config: AiConfigDto) => void;
}

const PRESETS = [
  {
    name: 'DSH / TRAE 闪速',
    baseUrl: 'http://localhost:8326/v1',
    model: 'trae/deepseek-v4.1-flash-1214',
  },
  {
    name: 'DSH / WorkBuddy',
    baseUrl: 'http://localhost:8326/v1',
    model: 'workbuddy/deepseek-v4.1-flash',
  },
  {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
  },
  {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    name: '硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
  },
  {
    name: 'Ollama 本地',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
  },
];

export function AiSettingsModal({ open, onClose, onSaved }: AiSettingsModalProps) {
  const [loading, setLoading] = useState(false);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiKeyMasked, setApiKeyMasked] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const [clearApiKey, setClearApiKey] = useState(false);
  const [model, setModel] = useState('');
  const [temperature, setTemperature] = useState(0.7);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [serverDefaultAvailable, setServerDefaultAvailable] = useState(false);
  const [serverDefaultModel, setServerDefaultModel] = useState('');
  const [profiles, setProfiles] = useState<AiModelProfileDto[]>([]);
  const [activeProfileId, setActiveProfileId] = useState('');
  const [profileName, setProfileName] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError('');
    setTestResult(null);
    setApiKeyInput('');
    setClearApiKey(false);

    api.ai
      .getConfig()
      .then(({ config }) => {
        setBaseUrl(config.baseUrl);
        setModel(config.model);
        setTemperature(config.temperature);
        setSystemPrompt(config.systemPrompt);
        setHasApiKey(config.hasApiKey);
        setApiKeyMasked(config.apiKeyMasked);
        setServerDefaultAvailable(config.serverDefaultAvailable);
        setServerDefaultModel(config.serverDefaultModel);
        setProfiles(config.profiles || []);
        setActiveProfileId(config.activeProfileId || '');
        setProfileName('');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : '加载设置失败');
      })
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  const handleSaveAsProfile = async () => {
    const trimmedName = profileName.trim();
    if (!trimmedName || !baseUrl.trim() || !model.trim()) {
      setError('保存为档位时，请填写档位名称、Base URL 和模型名称');
      return;
    }
    setSavingProfile(true);
    setError('');
    try {
      const { config } = await api.ai.createProfile({
        name: trimmedName,
        baseUrl: baseUrl.trim(),
        apiKey: apiKeyInput.trim() || undefined,
        reuseCurrentKey: !apiKeyInput.trim() && hasApiKey && !clearApiKey,
        model: model.trim(),
        temperature,
        systemPrompt: systemPrompt.trim(),
      });
      setProfiles(config.profiles || []);
      setActiveProfileId(config.activeProfileId || '');
      setProfileName('');
      onSaved(config);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存档位失败');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleActivateProfile = async (id: string) => {
    try {
      const { config } = await api.ai.activateProfile(id);
      setProfiles(config.profiles || []);
      setActiveProfileId(config.activeProfileId || '');
      onSaved(config);
    } catch (err) {
      setError(err instanceof Error ? err.message : '切换档位失败');
    }
  };

  const handleDeleteProfile = async (id: string) => {
    try {
      const { config } = await api.ai.deleteProfile(id);
      setProfiles(config.profiles || []);
      setActiveProfileId(config.activeProfileId || '');
      onSaved(config);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除档位失败');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { config } = await api.ai.saveConfig({
        baseUrl: baseUrl.trim(),
        apiKey: apiKeyInput.trim() || undefined,
        clearApiKey,
        model: model.trim(),
        temperature,
        systemPrompt: systemPrompt.trim(),
      });
      onSaved(config);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setError('');
    try {
      const res = await api.ai.test({
        baseUrl: baseUrl.trim() || undefined,
        apiKey: apiKeyInput.trim() || undefined,
        model: model.trim() || undefined,
      });
      setTestResult({
        ok: true,
        message: `连接成功（${res.latencyMs}ms）· 模型：${res.model} · 回复：「${res.reply}」`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : '连接测试失败',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(18, 28, 23, 0.42)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[520px] rounded-2xl border overflow-hidden animate-fade-up"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}
        >
          <div>
            <h3 className="text-sm font-semibold">AI 模型接口设置</h3>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              兼容所有 OpenAI `/chat/completions` 协议服务，个人密钥加密存储
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg cursor-pointer hover:opacity-75"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
            正在读取配置…
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
            {serverDefaultAvailable && (
              <div
                className="px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  服务器已提供默认模型（<strong>{serverDefaultModel}</strong>），留空即可直接使用；填写下方信息则优先使用你的个人接口。
                </span>
              </div>
            )}

            {/* 已保存多模型档位 */}
            <div
              className="p-3 rounded-xl border space-y-2"
              style={{ backgroundColor: 'var(--bg-list)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  多模型快捷档位（写作中可随时切换）
                </span>
                {activeProfileId && (
                  <button
                    type="button"
                    onClick={() => void handleActivateProfile('default')}
                    className="text-[11px] underline cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    切回默认配置
                  </button>
                )}
              </div>
              {profiles.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {profiles.map((p) => {
                    const active = p.id === activeProfileId;
                    return (
                      <div
                        key={p.id}
                        className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-lg text-xs border"
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--accent)',
                                borderColor: 'var(--accent)',
                                color: 'var(--accent-text)',
                              }
                            : {
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }
                        }
                      >
                        <button
                          type="button"
                          onClick={() => void handleActivateProfile(p.id)}
                          className="cursor-pointer"
                          title={`${p.model} (${p.baseUrl})`}
                        >
                          {p.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteProfile(p.id)}
                          title="删除档位"
                          className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="把下方配置另存为档位（如：快写润色 / 深度推理）"
                  className="flex-1 px-2.5 py-1.5 rounded-lg text-xs border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  disabled={savingProfile || !profileName.trim()}
                  onClick={() => void handleSaveAsProfile()}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 shrink-0"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <Plus className="w-3 h-3" /> 存为档位
                </button>
              </div>
            </div>

            {/* 快捷预设 */}
            <div>
              <span className="block text-[11px] mb-1.5" style={{ color: 'var(--text-muted)' }}>
                快速填入常用服务商
              </span>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => {
                      setBaseUrl(p.baseUrl);
                      setModel(p.model);
                      setTestResult(null);
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs border cursor-pointer transition-colors hover:opacity-85"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                Base URL（接口地址）
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="例如：https://api.deepseek.com 或 https://api.openai.com/v1"
                className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  模型名称（Model）
                </label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="deepseek-chat / gpt-4o-mini"
                  className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  创意温度（{temperature.toFixed(1)}）
                </label>
                <div className="flex items-center gap-2 h-[34px]">
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.1}
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                    className="flex-1 accent-[#2f7d65]"
                  />
                  <span className="text-[11px] w-10 text-right" style={{ color: 'var(--text-muted)' }}>
                    {temperature <= 0.3 ? '严谨' : temperature >= 1 ? '发散' : '均衡'}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                  <KeyRound className="w-3 h-3" /> API Key
                </label>
                {hasApiKey && !clearApiKey && (
                  <button
                    type="button"
                    onClick={() => setClearApiKey(true)}
                    className="text-[11px] cursor-pointer"
                    style={{ color: 'var(--danger)' }}
                  >
                    清除已存密钥（{apiKeyMasked}）
                  </button>
                )}
              </div>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => {
                  setApiKeyInput(e.target.value);
                  if (e.target.value) setClearApiKey(false);
                }}
                placeholder={
                  hasApiKey && !clearApiKey
                    ? '已加密保存，留空则保持原密钥不变'
                    : 'sk-...（本地 Ollama 可留空）'
                }
                autoComplete="off"
                className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                自定义写作风格提示词（可选）
              </label>
              <textarea
                rows={2}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder="例如：偏好汪曾祺式的简净白话，少用形容词堆砌，多留白。"
                className="w-full px-3 py-2 rounded-xl text-xs border outline-none resize-none leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {testResult && (
              <div
                className="px-3 py-2 rounded-xl text-xs flex items-start gap-2 leading-relaxed"
                style={{
                  backgroundColor: testResult.ok ? 'var(--accent-soft)' : 'var(--danger-soft)',
                  color: testResult.ok ? 'var(--accent)' : 'var(--danger)',
                }}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}

            {error && (
              <div
                className="px-3 py-2 rounded-xl text-xs"
                style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTest()}
                className="px-3.5 py-2 rounded-xl text-xs font-medium border flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                测试连通性
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  保存设置
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
