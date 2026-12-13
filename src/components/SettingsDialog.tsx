import { useState } from 'react';
import { DEFAULT_SETTINGS, type AppSettings } from '../lib/storage';

interface NumField {
  key: keyof AppSettings;
  label: string;
  step: number;
  min: number;
  help: string;
  int?: boolean;
}

const FIELDS: NumField[] = [
  { key: 'startingEquity', label: 'Simulated account equity ($)', step: 100, min: 100, help: 'Starting balance for the session.' },
  { key: 'dailyMaxLoss', label: 'Daily max loss ($)', step: 5, min: 5, help: 'Trading locks when session P&L (closed + open) hits −this. $60 = 60 ticks on 1 MGC.' },
  { key: 'roundTurnFee', label: 'Round-turn fee per contract ($)', step: 0.05, min: 0, help: 'Commission + exchange fees for entry and exit.' },
  { key: 'marketSlippageTicks', label: 'Market order slippage (ticks)', step: 1, min: 0, help: 'Adverse ticks added to market and flatten fills.', int: true },
  { key: 'stopSlippageTicks', label: 'Stop order slippage (ticks)', step: 1, min: 0, help: 'Adverse ticks added when stops trigger.', int: true },
  { key: 'defaultStopTicks', label: 'Default bracket stop-loss (ticks)', step: 1, min: 1, help: 'Distance from entry to the stop.', int: true },
  { key: 'defaultTargetTicks', label: 'Default bracket take-profit (ticks)', step: 1, min: 1, help: 'Playbook: 15–50 ticks.', int: true },
  { key: 'defaultQty', label: 'Default contracts', step: 1, min: 1, help: 'Start with 1.', int: true },
];

export function SettingsDialog({ settings, onSave, onClose }: { settings: AppSettings; onSave: (s: AppSettings) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal settings" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <h2 id="settings-title">Settings</h2>
        <div className="settings-grid">
          {FIELDS.map((f) => (
            <label key={f.key} className="field">
              <span>{f.label}</span>
              <input
                type="number"
                step={f.step}
                min={f.min}
                value={draft[f.key] as number}
                onChange={(e) => {
                  let v = Number(e.target.value);
                  if (!Number.isFinite(v)) return;
                  v = Math.max(f.min, f.int ? Math.round(v) : v);
                  set(f.key, v as never);
                }}
              />
              <small className="muted">{f.help}</small>
            </label>
          ))}
          <label className="toggle">
            <input type="checkbox" checked={draft.autoBracket} onChange={(e) => set('autoBracket', e.target.checked)} />
            <span>Attach OCO bracket by default</span>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={draft.blindModeDefault} onChange={(e) => set('blindModeDefault', e.target.checked)} />
            <span>Blind Mode on by default</span>
          </label>
          <label className="field">
            <span>Chart time axis</span>
            <select value={draft.axisTz} onChange={(e) => set('axisTz', e.target.value as AppSettings['axisTz'])}>
              <option value="America/New_York">New York (ET)</option>
              <option value="Australia/Hobart">Hobart (AEDT/AEST)</option>
            </select>
          </label>
        </div>
        <p className="muted small">Instrument: MGC · tick $0.10 = $1.00/contract (fixed).</p>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => setDraft({ ...DEFAULT_SETTINGS })}>
            Reset to defaults
          </button>
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
