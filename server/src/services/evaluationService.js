import { EVALUATION_DIMENSIONS, DEFAULT_EVALUATION_PROMPT } from '../config/constants.js';
import { env } from '../config/env.js';
import { AuctionRoom, Franchise, PlayingXI, TeamEvaluation } from '../models/index.js';
import { fail } from '../utils/errors.js';
import { recordAudit } from './auditService.js';
import { serializePoolEntry } from './roomService.js';

function clampScore(val) {
  return Number(Math.max(1.0, Math.min(10.0, val)).toFixed(1));
}

function hasSkill(player, keywords) {
  const hay = [
    ...(player.skillset || []),
    player.role || '',
    player.battingStyle || '',
    player.bowlingStyle || ''
  ]
    .join(' ')
    .toLowerCase();
  return keywords.some((kw) => hay.includes(kw));
}

/**
 * Modular EvaluationProvider interface:
 * 1. Prepares deterministic squad/XI composition metrics from real database records.
 * 2. If `AI_API_KEY` is configured in the environment, delegates narrative synthesis to the external provider
 *    (clean integration hook); otherwise uses the local structured rubric engine without hardcoding rankings.
 */
function scorePlayersWithRubric(players, target, rules, team) {
  const count = players.length;
  const batters = players.filter((p) => p.role === 'Batter');
  const wks = players.filter((p) => p.role === 'Wicketkeeper');
  const allRounders = players.filter((p) => p.role === 'All-rounder');
  const pacers = players.filter((p) => p.role === 'Bowler' || p.role === 'Fast bowler' || (p.role === 'All-rounder' && hasSkill(p, ['fast', 'pace', 'medium', 'seam'])));
  const spinners = players.filter((p) => p.role === 'Spinner' || (p.role === 'All-rounder' && hasSkill(p, ['spin', 'orthodox', 'legbreak', 'offbreak', 'mystery'])));
  const overseas = players.filter((p) => p.overseas);
  const capped = players.filter((p) => p.capped);

  const ppBatters = players.filter((p) => ['Batter', 'Wicketkeeper', 'All-rounder'].includes(p.role) && hasSkill(p, ['top order', 'opener', 'powerplay', 'anchor']));
  const midBatters = players.filter((p) => ['Batter', 'Wicketkeeper', 'All-rounder'].includes(p.role) && hasSkill(p, ['middle', 'anchor', 'spin', 'all-rounder']));
  const deathBatters = players.filter((p) => ['Batter', 'Wicketkeeper', 'All-rounder'].includes(p.role) && hasSkill(p, ['finisher', 'power hitter', 'death', 'lower order']));

  const ppBowlers = players.filter((p) => ['Fast bowler', 'Spinner', 'All-rounder'].includes(p.role) && hasSkill(p, ['swing', 'powerplay', 'new ball', 'mystery']));
  const midBowlers = players.filter((p) => ['Spinner', 'All-rounder', 'Fast bowler'].includes(p.role) && hasSkill(p, ['middle', 'spin', 'orthodox', 'legbreak', 'offbreak']));
  const deathBowlers = players.filter((p) => ['Fast bowler', 'All-rounder'].includes(p.role) && hasSkill(p, ['death', 'yorker', 'express pace', 'pace']));

  const targetCount = target === 'playing_xi' ? 11 : Math.max(rules.minSquad || 11, 16);
  const totalBowlers = new Set([...pacers.map((p) => String(p._id)), ...spinners.map((p) => String(p._id))]).size;
  const totalBatters = batters.length + wks.length + allRounders.length;

  const scores = {
    battingStrength: clampScore(3.5 + totalBatters * 0.75 + capped.length * 0.15),
    powerplayBatting: clampScore(3.8 + ppBatters.length * 1.15),
    middleOverBatting: clampScore(3.8 + (midBatters.length + Math.floor(batters.length * 0.5)) * 0.95),
    deathOverBatting: clampScore(3.5 + deathBatters.length * 1.3 + allRounders.length * 0.35),
    powerplayBowling: clampScore(3.6 + ppBowlers.length * 1.2 + Math.min(2, pacers.length) * 0.4),
    middleOverBowling: clampScore(3.6 + (midBowlers.length + spinners.length * 0.6) * 1.05),
    deathOverBowling: clampScore(3.4 + deathBowlers.length * 1.35),
    paceDepth: clampScore(3.2 + pacers.length * 1.2),
    spinDepth: clampScore(3.2 + spinners.length * 1.35),
    allRounderStrength: clampScore(3.0 + allRounders.length * 1.65),
    wicketkeeping: clampScore(wks.length === 0 ? 1.5 : 5.5 + Math.min(3, wks.length) * 1.3),
    overseasUtilization: clampScore(
      overseas.length === 0
        ? 4.0
        : target === 'playing_xi'
          ? overseas.length <= (rules.xiConstraints?.maxOverseas ?? 4)
            ? 6.0 + overseas.length * 0.85
            : 2.5
          : overseas.length <= rules.maxOverseas
            ? 5.5 + Math.min(overseas.length, rules.maxOverseas) * 0.5
            : 2.5
    ),
    squadBalance: clampScore(
      3.5 +
        (wks.length >= 1 ? 1.5 : 0) +
        (totalBowlers >= 5 ? 1.8 : totalBowlers * 0.3) +
        (totalBatters >= 6 ? 1.5 : totalBatters * 0.2) +
        (allRounders.length >= 2 ? 1.2 : allRounders.length * 0.5)
    ),
    benchStrength: clampScore(
      target === 'playing_xi'
        ? 4.0 + Math.max(0, (team.players?.length || count) - 11) * 0.55
        : 3.0 + Math.max(0, count - 11) * 0.5
    )
  };

  const overallAvg =
    Object.values(scores).reduce((sum, s) => sum + s, 0) / Object.keys(scores).length;
  const completenessFactor = count === 0 ? 0.2 : Math.min(1, count / Math.min(11, targetCount));
  const overallStrength = clampScore(overallAvg * completenessFactor);

  // Dimension 16: Weaknesses & improvements readiness score
  const weaknesses = [];
  const improvements = [];
  const strengths = [];

  if (wks.length === 0) {
    weaknesses.push('No specialist wicketkeeper in selection');
    improvements.push('Acquire or include a specialist wicketkeeper-batter');
  } else {
    strengths.push(`${wks.length} wicketkeeping option(s) (${wks.map((w) => w.name).slice(0, 2).join(', ')})`);
  }
  if (deathBowlers.length < 2) {
    weaknesses.push('Limited specialist death-over bowling options');
    improvements.push('Target yorker/death-over pace specialists in recall or trade window');
  } else {
    strengths.push(`Strong death-bowling unit (${deathBowlers.map((b) => b.name).slice(0, 2).join(', ')})`);
  }
  if (spinners.length < 2) {
    weaknesses.push('Thin spin bowling depth for middle overs');
    improvements.push('Add a wrist-spinner or finger-spin all-rounder');
  } else {
    strengths.push(`Balanced spin attack (${spinners.length} options)`);
  }
  if (allRounders.length < 2) {
    weaknesses.push('Low multi-dimensional all-rounder coverage');
    improvements.push('Strengthen XI flexibility with batting/bowling all-rounders');
  } else {
    strengths.push(`${allRounders.length} all-rounders providing 6th-bowler flexibility`);
  }
  if (deathBatters.length < 2) {
    weaknesses.push('Finisher / lower-order power hitting depth is light');
    improvements.push('Add designated finishers for overs 16–20');
  } else {
    strengths.push(`Explosive finishing core (${deathBatters.map((b) => b.name).slice(0, 2).join(', ')})`);
  }
  if (count < (rules.minSquad || 11)) {
    weaknesses.push(`Squad below minimum threshold (${count}/${rules.minSquad || 11})`);
    improvements.push(`Fill remaining ${(rules.minSquad || 11) - count} mandatory squad slots`);
  }

  const weaknessesScore = clampScore(10 - weaknesses.length * 1.3);

  const dimensionSummaries = {
    overallStrength: `Composite strength across ${count} evaluated player(s) (${target === 'playing_xi' ? 'Playing XI' : 'Full Squad'}).`,
    battingStrength: `${totalBatters} batting options (${batters.length} batters, ${wks.length} WK, ${allRounders.length} AR).`,
    powerplayBatting: `${ppBatters.length} top-order/powerplay batting options identified.`,
    middleOverBatting: `${midBatters.length} middle-order anchors/spin hitters.`,
    deathOverBatting: `${deathBatters.length} finisher/power-hitting profiles.`,
    powerplayBowling: `${ppBowlers.length} new-ball/powerplay bowling threats.`,
    middleOverBowling: `${midBowlers.length} middle-overs control bowlers.`,
    deathOverBowling: `${deathBowlers.length} death-overs pace/yorker specialists.`,
    paceDepth: `${pacers.length} pace bowling options in the unit.`,
    spinDepth: `${spinners.length} spin bowling options in the unit.`,
    allRounderStrength: `${allRounders.length} all-rounders supporting balance.`,
    wicketkeeping: `${wks.length} specialist wicketkeeper(s) available.`,
    overseasUtilization: `${overseas.length} overseas player(s) utilized.`,
    squadBalance: `${count} total players across batters (${batters.length}), WK (${wks.length}), AR (${allRounders.length}), bowlers (${pacers.length + spinners.length - allRounders.length}).`,
    benchStrength: `${Math.max(0, (team.players?.length || count) - 11)} reserve squad players beyond a starting XI.`,
    weaknessesAndImprovements: weaknesses.length ? weaknesses.join('; ') : 'No critical structural gaps detected.'
  };

  const fullScores = { ...scores, overallStrength, weaknessesAndImprovements: weaknessesScore };
  const dimensions = EVALUATION_DIMENSIONS.map((d) => ({
    key: d.key,
    label: d.label,
    score: fullScores[d.key] ?? overallStrength,
    summary: dimensionSummaries[d.key] || ''
  }));

  return {
    overallScore: overallStrength,
    dimensions,
    strengths: strengths.length ? strengths : ['Squad building in progress'],
    weaknesses: weaknesses.length ? weaknesses : ['No major gaps identified at this stage'],
    improvements: improvements.length ? improvements : ['Maintain balance during remaining auction/trade windows'],
    reasoning: `${team.name} scored ${overallStrength}/10 based on ${count} ${
      target === 'playing_xi' ? 'Playing XI' : 'squad'
    } players (${batters.length} Bat, ${wks.length} WK, ${allRounders.length} AR, ${pacers.length} Pace, ${spinners.length} Spin, ${overseas.length} Overseas).`,
    metricsSnapshot: {
      evaluatedCount: count,
      batters: batters.length,
      wicketkeepers: wks.length,
      allRounders: allRounders.length,
      pacers: pacers.length,
      spinners: spinners.length,
      overseas: overseas.length
    }
  };
}

async function callGeminiEvaluation({ apiKey, model, roomName, target, prompt, teamsPayload }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const dimensionList = EVALUATION_DIMENSIONS.map((d) => `${d.key} (${d.label})`).join(', ');

  const systemInstruction = [
    'You are an elite IPL cricket analyst and auction tactician.',
    `Evaluate each franchise's ${target === 'playing_xi' ? 'Final Playing XI (with C/VC/WK & Bench)' : 'Full Squad'} strictly from the JSON data provided.`,
    `Custom evaluation guidance from Organizer: ${prompt}`,
    `Return ONLY valid JSON with this exact schema:`,
    `{ "comparisonSummary": "string", "teams": [ { "shortName": "string", "overallScore": number (1.0-10.0), "reasoning": "string", "strengths": ["string"], "weaknesses": ["string"], "improvements": ["string"], "dimensions": [ { "key": "string", "score": number (1.0-10.0), "summary": "string" } ] } ] }`,
    `Each team's dimensions array MUST contain all 16 dimension keys exactly once: ${dimensionList}.`
  ].join('\n');

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `${systemInstruction}\n\nRoom: ${roomName}\nTarget: ${target}\nTeams Data:\n${JSON.stringify(teamsPayload, null, 2)}`
            }
          ]
        }
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.25
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw fail(`Gemini API error (${response.status}): ${errText.slice(0, 220)}`, 502);
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw fail('Gemini API returned an empty evaluation response', 502);
  }

  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw fail('Could not parse structured JSON from Gemini API response', 502);
  }
  return parsed;
}

export async function runTeamEvaluation({
  roomId,
  scope = 'all',
  target = 'squad',
  franchiseId = null,
  prompt = '',
  apiKey = '',
  model = '',
  actorId
}) {
  const room = await AuctionRoom.findById(roomId).lean();
  if (!room) throw fail('Room not found', 404);

  const effectivePrompt = prompt?.trim() || room.evaluationPrompt || DEFAULT_EVALUATION_PROMPT;
  const effectiveApiKey = (apiKey || env.geminiApiKey || '').trim();
  const effectiveModel = (model || env.geminiModel || 'gemini-2.5-flash').trim();

  const franchiseFilter = { room: roomId };
  if (scope === 'franchise') {
    if (!franchiseId) throw fail('Select a franchise for individual evaluation', 400);
    franchiseFilter._id = franchiseId;
  }

  const franchises = await Franchise.find(franchiseFilter)
    .populate({ path: 'players', populate: { path: 'player' } })
    .lean();

  if (!franchises.length) throw fail('No franchises found to evaluate', 404);

  const xis =
    target === 'playing_xi'
      ? await PlayingXI.find({ room: roomId })
          .populate({ path: 'players', populate: { path: 'player' } })
          .populate({ path: 'captain', populate: { path: 'player' } })
          .populate({ path: 'viceCaptain', populate: { path: 'player' } })
          .populate({ path: 'wicketkeeper', populate: { path: 'player' } })
          .lean()
      : [];
  const xiByFranchise = new Map(xis.map((x) => [String(x.franchise), x]));

  const baselineEvaluated = franchises.map((team) => {
    let sourceEntries = (team.players || []).map(serializePoolEntry);
    let xiMeta = null;
    if (target === 'playing_xi') {
      const xi = xiByFranchise.get(String(team._id));
      sourceEntries = xi ? (xi.players || []).map(serializePoolEntry) : [];
      if (xi) {
        xiMeta = {
          captain: xi.captain?.player?.name || '',
          viceCaptain: xi.viceCaptain?.player?.name || '',
          wicketkeeper: xi.wicketkeeper?.player?.name || '',
          benchCount: xi.bench?.length || 0
        };
      }
    }

    const analysis = scorePlayersWithRubric(sourceEntries, target, room.rules, team);
    return {
      team,
      sourceEntries,
      xiMeta,
      baseResult: {
        franchise: team._id,
        franchiseName: team.name,
        shortName: team.shortName || team.name,
        rank: 0,
        ...analysis
      }
    };
  });

  let evaluated = baselineEvaluated.map((item) => item.baseResult);
  let providerName = 'structured-rubric-engine';
  let customComparison = '';

  if (effectiveApiKey) {
    const teamsPayload = baselineEvaluated.map(({ team, sourceEntries, xiMeta, baseResult }) => ({
      franchiseName: team.name,
      shortName: team.shortName || team.name,
      xiMeta,
      metrics: baseResult.metricsSnapshot,
      players: sourceEntries.map((p) => ({
        name: p.name,
        role: p.role,
        battingStyle: p.battingStyle,
        bowlingStyle: p.bowlingStyle,
        nationality: p.nationality,
        overseas: p.overseas,
        capped: p.capped,
        skillset: p.skillset
      }))
    }));

    const aiOut = await callGeminiEvaluation({
      apiKey: effectiveApiKey,
      model: effectiveModel,
      roomName: room.name,
      target,
      prompt: effectivePrompt,
      teamsPayload
    });

    const aiTeams = Array.isArray(aiOut?.teams) ? aiOut.teams : [];
    evaluated = baselineEvaluated.map(({ baseResult }) => {
      const matched = aiTeams.find(
        (t) =>
          String(t.shortName || '').toLowerCase() === String(baseResult.shortName || '').toLowerCase() ||
          String(t.franchiseName || '').toLowerCase() === String(baseResult.franchiseName || '').toLowerCase()
      );
      if (!matched) return baseResult;

      const aiDims = Array.isArray(matched.dimensions) ? matched.dimensions : [];
      const mergedDimensions = EVALUATION_DIMENSIONS.map((dim) => {
        const foundDim = aiDims.find((d) => d.key === dim.key);
        const fallbackDim = baseResult.dimensions.find((d) => d.key === dim.key);
        return {
          key: dim.key,
          label: dim.label,
          score: Number.isFinite(Number(foundDim?.score)) ? clampScore(Number(foundDim.score)) : fallbackDim.score,
          summary: String(foundDim?.summary || fallbackDim.summary || '')
        };
      });

      const computedOverall = Number.isFinite(Number(matched.overallScore))
        ? clampScore(Number(matched.overallScore))
        : baseResult.overallScore;

      return {
        ...baseResult,
        overallScore: computedOverall,
        dimensions: mergedDimensions,
        strengths: Array.isArray(matched.strengths) && matched.strengths.length ? matched.strengths.map(String) : baseResult.strengths,
        weaknesses: Array.isArray(matched.weaknesses) && matched.weaknesses.length ? matched.weaknesses.map(String) : baseResult.weaknesses,
        improvements:
          Array.isArray(matched.improvements) && matched.improvements.length
            ? matched.improvements.map(String)
            : baseResult.improvements,
        reasoning: String(matched.reasoning || baseResult.reasoning)
      };
    });

    providerName = `gemini/${effectiveModel}`;
    customComparison = String(aiOut?.comparisonSummary || '').trim();
  }

  // Sort dynamically by computed overallScore to assign objective ranks
  evaluated.sort((a, b) => b.overallScore - a.overallScore);
  evaluated.forEach((item, idx) => {
    item.rank = idx + 1;
  });

  const comparisonSummary =
    customComparison ||
    (evaluated.length > 1
      ? `Top-ranked ${target === 'playing_xi' ? 'Playing XI' : 'Squad'}: ${evaluated[0].franchiseName} (${evaluated[0].overallScore}/10), followed by ${evaluated
          .slice(1, 3)
          .map((e) => `${e.franchiseName} (${e.overallScore}/10)`)
          .join(', ')}.`
      : `${evaluated[0].franchiseName} evaluated at ${evaluated[0].overallScore}/10.`);

  const record = await TeamEvaluation.create({
    room: roomId,
    franchise: scope === 'franchise' ? franchiseId : null,
    scope,
    target,
    provider: providerName,
    promptUsed: effectivePrompt,
    results: evaluated,
    comparisonSummary,
    createdBy: actorId
  });

  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'organizer',
    action: 'evaluation.generated',
    targetType: 'TeamEvaluation',
    targetId: record._id,
    details: { scope, target, provider: providerName, franchisesEvaluated: evaluated.length }
  });

  return record;
}

export async function getEvaluationProviderStatus() {
  return {
    geminiConfigured: Boolean(env.geminiApiKey),
    defaultModel: env.geminiModel || 'gemini-2.5-flash'
  };
}

export async function listEvaluations(roomId) {
  return TeamEvaluation.find({ room: roomId }).sort({ createdAt: -1 }).limit(20).populate('createdBy', 'name').lean();
}
