import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { BrainCircuit, Play, Save } from 'lucide-react';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';

export function EvaluationPage() {
  const { id } = useParams();
  const { notify } = useAuth();
  const { room, franchises, isOrganizer } = useRoom();

  const [prompt, setPrompt] = useState(room?.evaluationPrompt || '');
  const [scope, setScope] = useState('all');
  const [target, setTarget] = useState('playing_xi');
  const [franchiseId, setFranchiseId] = useState(franchises[0]?._id || '');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash');
  const [providerStatus, setProviderStatus] = useState({ geminiConfigured: false, defaultModel: 'gemini-2.5-flash' });
  const [history, setHistory] = useState([]);
  const [selectedEval, setSelectedEval] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadHistory = async () => {
    try {
      const [{ data }, cfgRes] = await Promise.all([
        api.get(`/rooms/${id}/evaluations`),
        api.get(`/rooms/${id}/evaluations/config`).catch(() => ({ data: null }))
      ]);
      setHistory(data);
      if (data.length && !selectedEval) setSelectedEval(data[0]);
      if (cfgRes?.data) {
        setProviderStatus(cfgRes.data);
        if (cfgRes.data.defaultModel) setGeminiModel(cfgRes.data.defaultModel);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadHistory();
  }, [id]);

  useEffect(() => {
    if (room?.evaluationPrompt) setPrompt(room.evaluationPrompt);
  }, [room?.evaluationPrompt]);

  const savePrompt = async () => {
    setBusy(true);
    try {
      await api.post(`/rooms/${id}/evaluation-prompt`, { prompt });
      notify('Custom evaluation prompt saved');
    } catch (err) {
      notify(getErrorMessage(err, 'Could not save prompt'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const runEvaluation = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/rooms/${id}/evaluations/run`, {
        scope,
        target,
        franchiseId: scope === 'franchise' ? franchiseId || franchises[0]?._id : undefined,
        prompt,
        apiKey: geminiApiKey.trim() || undefined,
        model: geminiModel
      });
      notify('Team evaluation completed');
      setSelectedEval(data);
      await loadHistory();
    } catch (err) {
      notify(getErrorMessage(err, 'Evaluation failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Modular Evaluation Engine</p>
        <h1 className="font-display text-3xl font-bold text-white">AI Team Evaluation (16 Dimensions)</h1>
        <p className="text-xs text-slate-400 mt-1">
          Evaluates real franchise squads and Playing XIs dynamically across all 16 tactical dimensions. Works locally without an external AI key.
        </p>
      </div>

      {isOrganizer && (
        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-white inline-flex items-center gap-2">
              <BrainCircuit size={18} className="text-emerald-400" /> Gemini AI &amp; Prompt Runner
            </h2>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                providerStatus.geminiConfigured || geminiApiKey.trim()
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              {providerStatus.geminiConfigured
                ? `Gemini Ready (${providerStatus.defaultModel})`
                : geminiApiKey.trim()
                  ? 'Using Provided Gemini Key'
                  : 'Offline Rubric (Add GEMINI_API_KEY)'}
            </span>
          </div>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-white"
            placeholder="Enter custom evaluation criteria prompt…"
          />

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">
                Gemini API Key {providerStatus.geminiConfigured ? '(Configured on server — optional override)' : '(Optional for Gemini live AI)'}
              </span>
              <input
                type="password"
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
                placeholder={providerStatus.geminiConfigured ? 'Using server GEMINI_API_KEY' : 'Paste GEMINI_API_KEY (or set in server/.env)'}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">Gemini Model</span>
              <select
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                <option value="gemini-2.5-flash">gemini-2.5-flash (Recommended)</option>
                <option value="gemini-2.5-pro">gemini-2.5-pro</option>
                <option value="gemini-2.0-flash">gemini-2.0-flash</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select value={scope} onChange={(e) => setScope(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="all">Evaluate All Franchises</option>
              <option value="franchise">Single Franchise</option>
            </select>
            {scope === 'franchise' && (
              <select value={franchiseId} onChange={(e) => setFranchiseId(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
                {franchises.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
              </select>
            )}
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="playing_xi">Final Playing XI</option>
              <option value="squad">Complete Squad</option>
            </select>

            <button type="button" disabled={busy} onClick={savePrompt} className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
              <Save size={14} /> Save Prompt
            </button>
            <button type="button" disabled={busy} onClick={runEvaluation} className="rounded-lg bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 inline-flex items-center gap-1.5">
              <Play size={14} /> Run Evaluation
            </button>
          </div>
        </section>
      )}

      {history.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400">Saved Evaluations:</span>
          {history.map((item) => (
            <button
              key={item._id}
              type="button"
              onClick={() => setSelectedEval(item)}
              className={`rounded-lg border px-3 py-1.5 text-xs ${
                selectedEval?._id === item._id
                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-[#0f172a] text-slate-300'
              }`}
            >
              {item.target === 'playing_xi' ? 'XI' : 'Squad'} · {item.scope === 'all' ? 'All Teams' : 'Single'} · {new Date(item.createdAt).toLocaleTimeString()}
            </button>
          ))}
        </div>
      )}

      {selectedEval ? (
        <div className="space-y-5">
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-100">
            <div className="font-bold uppercase tracking-wider text-[10px] text-emerald-300 mb-1">
              Comparative Summary · Provider: {selectedEval.provider}
            </div>
            {selectedEval.comparisonSummary}
          </div>

          <div className="grid md:grid-cols-2 gap-5">
            {selectedEval.results.map((res) => (
              <article key={res.franchise} className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-3">
                    <TeamLogo franchise={franchises.find((f) => String(f._id) === String(res.franchise)) || { name: res.franchiseName, shortName: res.shortName }} size="md" />
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Rank #{res.rank}</span>
                      <h3 className="font-display text-2xl font-bold text-white">{res.franchiseName}</h3>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-slate-400">Overall Score</div>
                    <div className="font-display text-3xl font-extrabold text-emerald-400">{res.overallScore}/10</div>
                  </div>
                </div>

                <p className="text-xs text-slate-300">{res.reasoning}</p>

                <div className="grid grid-cols-2 gap-2">
                  {res.dimensions.map((d) => (
                    <div key={d.key} className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-300 truncate">{d.label}</span>
                        <strong className="text-emerald-300">{d.score}</strong>
                      </div>
                      <div className="mt-1 h-1 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full bg-emerald-400" style={{ width: `${d.score * 10}%` }} />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-xs pt-1">
                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
                    <div className="font-semibold text-emerald-300 mb-1">Strengths</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                      {res.strengths.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  </div>
                  <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-3">
                    <div className="font-semibold text-red-300 mb-1">Weaknesses & Improvements</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                      {res.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
                      {res.improvements.map((imp, i) => <li key={`imp-${i}`} className="text-amber-200">{imp}</li>)}
                    </ul>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-8 text-center text-xs text-slate-400">
          No evaluations have been generated for this room yet.
        </div>
      )}
    </div>
  );
}
