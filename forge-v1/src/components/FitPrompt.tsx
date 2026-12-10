/**
 * What other FORGE pilots report for this system and structure type, put as a question: "is this still correct?".
 * Nothing is filled in until the pilot says yes, and nothing is stored until they save.
 */

import { useState, type FC } from 'react';
import type { StructureFitSuggestion } from '../types';

interface FitPromptProps {
  suggestions: StructureFitSuggestion[];
  systemName:  string | null;
  rigs:        number[];
  tax:         number;
  onUse:       (suggestion: StructureFitSuggestion) => void;
}

const keyOf = (s: StructureFitSuggestion) => `${s.rig_ids.join('-')}|${s.facility_tax}`;

const FitPrompt: FC<FitPromptProps> = ({ suggestions, systemName, rigs, tax, onUse }) => {
  const [rejected, setRejected] = useState<ReadonlySet<string>>(new Set());

  const offer = suggestions.find((s) => !rejected.has(keyOf(s)));
  if (!offer) {
    return suggestions.length > 0
      ? <div className="fit-prompt">OK. Pick your rigs below; saving updates what the next pilot is offered.</div>
      : null;
  }
  const matches = offer.facility_tax === tax && offer.rig_ids.length === rigs.length
    && offer.rig_ids.every((id) => rigs.includes(id));
  if (matches) {
    return <div className="fit-prompt fit-prompt-done">✓ Matches what other pilots report. Remember to save.</div>;
  }

  return (
    <div className="fit-prompt">
      <strong>
        {offer.reports} pilot{offer.reports > 1 ? 's report' : ' reports'} this setup for{' '}
        {offer.same_structure ? 'your structure' : systemName ?? 'this system'}. Is it still correct?
      </strong>
      <ul>
        {offer.rig_names.map((name) => <li key={name}>{name.replace(/^Standup /, '')}</li>)}
        <li>Facility tax {offer.facility_tax}%</li>
      </ul>
      <div className="fit-prompt-actions">
        <button type="button" className="btn btn-primary" onClick={() => onUse(offer)}>Yes, fill it in</button>
        <button type="button" className="btn" onClick={() => setRejected(new Set(rejected).add(keyOf(offer)))}>
          No, that&apos;s wrong
        </button>
      </div>
    </div>
  );
};

export default FitPrompt;
