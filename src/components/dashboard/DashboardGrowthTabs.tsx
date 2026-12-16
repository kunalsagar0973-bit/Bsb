import React, { useCallback, useEffect, useState } from 'react';
import { Download, Play, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { SafeHtmlFrame, StatusLabel, formatBytes, formatDateTime } from '../BrandMark';

export function TemplatesTab() {
  const { apiFetch, activeWorkspace } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [htmlBody, setHtmlBody] = useState('<h1>Hello {{first_name}}</h1><p>Welcome to VARKYRO.</p>');
  const [textBody, setTextBody] = useState('Hello {{first_name}}, welcome to VARKYRO.');
  const [status, setStatus] = useState<'draft' | 'published'>('published');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch('/api/templates');
    if (res.ok) setRows((await res.json()).templates ?? []);
  }, [apiFetch, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const url = editing ? `/api/templates/${editing}` : '/api/templates';
    const method = editing ? 'PATCH' : 'POST';
    const res = await apiFetch(url, {
      method,
      body: JSON.stringify({ name, subject, htmlBody, textBody, status }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error);
      return;
    }
    setEditing(null);
    setName('');
    setSubject('');
    await load();
  };

  const startEdit = (t: any) => {
    setEditing(t.id);
    setName(t.name);
    setSubject(t.subject);
    setHtmlBody(t.htmlBody);
    setTextBody(t.textBody || '');
    setStatus(t.status === 'published' ? 'published' : 'draft');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Templates</h1>
        <p className="text-xs text-[#8B8B94] mt-1">Versioned HTML & text templates with automatic <code className="text-[#D4D4D8]">{'{{variable}}'}</code> extraction and HTML-escaped rendering.</p>
      </div>
      {error && <div className="p-3 text-xs text-red-300 border border-red-900/60 rounded-md">{error}</div>}

      <div className="grid lg:grid-cols-12 gap-6">
        <form onSubmit={handleSave} className="lg:col-span-6 p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">{editing ? 'Edit template (increments version)' : 'New template'}</h2>
            {editing && (
              <button type="button" onClick={() => setEditing(null)} className="text-xs text-[#A1A1AA] underline cursor-pointer">Cancel edit</button>
            )}
          </div>
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Template name (e.g. Welcome email)" className="w-full px-3 py-2 text-sm bg-[#050505] border border-[#242429] rounded-md text-white" />
          <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject: Welcome, {{first_name}}" className="w-full px-3 py-2 text-sm bg-[#050505] border border-[#242429] rounded-md text-white" />
          <textarea required rows={7} value={htmlBody} onChange={(e) => setHtmlBody(e.target.value)} className="w-full px-3 py-2 text-xs font-mono bg-[#050505] border border-[#242429] rounded-md text-white" />
          <textarea rows={3} value={textBody} onChange={(e) => setTextBody(e.target.value)} placeholder="Plain text body" className="w-full px-3 py-2 text-xs font-mono bg-[#050505] border border-[#242429] rounded-md text-white" />
          <div className="flex items-center justify-between gap-3">
            <select value={status} onChange={(e) => setStatus(e.target.value as any)} className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white">
              <option value="draft">Draft</option>
              <option value="published">Published</option>
            </select>
            <button type="submit" className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">
              {editing ? 'Save new version' : 'Create template'}
            </button>
          </div>
        </form>

        <div className="lg:col-span-6 p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <h2 className="text-sm font-semibold text-white">Live sandboxed preview</h2>
          <SafeHtmlFrame html={htmlBody} className="w-full h-[360px]" />
        </div>
      </div>

      <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
            <tr>
              <th className="px-4 py-3 font-medium">Name / Slug</th>
              <th className="px-4 py-3 font-medium">Variables</th>
              <th className="px-4 py-3 font-medium">Version</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1D1D21]">
            {rows.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-[#8B8B94]">No templates yet.</td></tr>
            ) : (
              rows.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-2.5">
                    <div className="text-white font-medium">{t.name}</div>
                    <div className="font-mono text-[#71717A]">{t.slug}</div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[#A1A1AA]">{(t.variables ?? []).join(', ') || 'None'}</td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-[#D4D4D8]">v{t.version}</td>
                  <td className="px-4 py-2.5"><StatusLabel status={t.status} /></td>
                  <td className="px-4 py-2.5 text-right space-x-3">
                    <button type="button" onClick={() => startEdit(t)} className="text-white hover:underline cursor-pointer">Edit</button>
                    <button type="button" onClick={async () => { await apiFetch(`/api/templates/${t.id}`, { method: 'DELETE' }); await load(); }} className="text-red-400 hover:underline cursor-pointer">Delete</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ContactsTab() {
  const { apiFetch, activeWorkspace } = useApp();
  const [sub, setSub] = useState<'contacts' | 'segments' | 'verify'>('contacts');
  const [contacts, setContacts] = useState<any[]>([]);
  const [segments, setSegments] = useState<any[]>([]);
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [tags, setTags] = useState('');
  const [consentSource, setConsentSource] = useState('signup_form');
  const [csv, setCsv] = useState('');
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const [segName, setSegName] = useState('');
  const [segTag, setSegTag] = useState('');
  const [segConsent, setSegConsent] = useState('subscribed');

  const [verifyInput, setVerifyInput] = useState('');
  const [verifyRes, setVerifyRes] = useState<any>(null);
  const [verifying, setVerifying] = useState(false);

  const load = useCallback(async () => {
    const [cRes, sRes] = await Promise.all([apiFetch('/api/contacts'), apiFetch('/api/segments')]);
    if (cRes.ok) setContacts((await cRes.json()).contacts ?? []);
    if (sRes.ok) setSegments((await sRes.json()).segments ?? []);
  }, [apiFetch, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/contacts', {
      method: 'POST',
      body: JSON.stringify({
        email,
        firstName,
        consentStatus: 'subscribed',
        consentSource,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      }),
    });
    if (res.ok) {
      setEmail('');
      setFirstName('');
      setTags('');
      await load();
    }
  };

  const handleImport = async () => {
    setImportMsg(null);
    const res = await apiFetch('/api/contacts/import', {
      method: 'POST',
      body: JSON.stringify({ csv, consentSource: 'csv_import' }),
    });
    const json = await res.json();
    setImportMsg(res.ok ? `Imported ${json.imported}, skipped ${json.skipped} invalid row(s).` : json.error);
    setCsv('');
    await load();
  };

  const handleExport = async () => {
    const res = await apiFetch('/api/contacts/export');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'varkyro-contacts.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifying(true);
    try {
      const res = await apiFetch('/api/verify-email', {
        method: 'POST',
        body: JSON.stringify({ email: verifyInput }),
      });
      setVerifyRes(await res.json());
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Contacts & Segments</h1>
          <p className="text-xs text-[#8B8B94] mt-1">Consent-tracked audience directory with CSV import/export, dynamic segments, and live MX verification.</p>
        </div>
        <div className="flex items-center gap-1 bg-[#0B0B0C] border border-[#1D1D21] p-1 rounded-md">
          {[
            { id: 'contacts', label: `Contacts (${contacts.length})` },
            { id: 'segments', label: `Segments (${segments.length})` },
            { id: 'verify', label: 'Email Verifier' },
          ].map((t) => (
            <button key={t.id} type="button" onClick={() => setSub(t.id as any)} className={`px-3 py-1.5 text-xs font-medium rounded-sm cursor-pointer ${sub === t.id ? 'bg-white text-[#050505]' : 'text-[#A1A1AA] hover:text-white'}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {sub === 'contacts' && (
        <div className="space-y-6">
          <form onSubmit={handleAdd} className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md grid sm:grid-cols-5 gap-3 items-end">
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="user@example.com" className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
            <input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First name" className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="tags (comma-sep)" className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
            <input value={consentSource} onChange={(e) => setConsentSource(e.target.value)} placeholder="Consent source" className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
            <button type="submit" className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">Add contact</button>
          </form>

          <div className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-white">Bulk CSV import (headers: email,first_name,last_name,consent_status,tags)</span>
              <button type="button" onClick={handleExport} className="inline-flex items-center gap-1 text-xs text-[#D4D4D8] hover:text-white cursor-pointer">
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
            <textarea rows={3} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={'email,first_name,consent_status,tags\nava@example.com,Ava,subscribed,beta|founders'} className="w-full px-3 py-2 text-xs font-mono bg-[#050505] border border-[#242429] rounded-md text-white" />
            <div className="flex items-center gap-3">
              <button type="button" onClick={handleImport} disabled={!csv.trim()} className="px-3 py-1.5 text-xs font-medium text-white border border-[#2A2A30] hover:border-white rounded-md disabled:opacity-50 cursor-pointer">Import CSV</button>
              {importMsg && <span className="text-xs text-emerald-400">{importMsg}</span>}
            </div>
          </div>

          <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
                <tr>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Consent</th>
                  <th className="px-4 py-3 font-medium">Source</th>
                  <th className="px-4 py-3 font-medium">Tags</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D1D21]">
                {contacts.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-[#8B8B94]">No contacts yet.</td></tr>
                ) : (
                  contacts.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-mono text-white">{c.email}</td>
                      <td className="px-4 py-2.5 text-[#D4D4D8]">{[c.firstName, c.lastName].filter(Boolean).join(' ') || '—'}</td>
                      <td className="px-4 py-2.5"><StatusLabel status={c.consentStatus} /></td>
                      <td className="px-4 py-2.5 text-[#8B8B94]">{c.consentSource || '—'}</td>
                      <td className="px-4 py-2.5 font-mono text-[#71717A]">{(c.tags ?? []).join(', ') || '—'}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" onClick={async () => { await apiFetch(`/api/contacts/${c.id}`, { method: 'DELETE' }); await load(); }} className="text-red-400 hover:underline cursor-pointer">Delete</button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {sub === 'segments' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/segments', {
                method: 'POST',
                body: JSON.stringify({ name: segName, rules: { consentStatus: segConsent || undefined, tag: segTag || undefined } }),
              });
              setSegName('');
              setSegTag('');
              await load();
            }}
            className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md flex flex-wrap gap-3 items-end"
          >
            <input required value={segName} onChange={(e) => setSegName(e.target.value)} placeholder="Segment name" className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white flex-1 min-w-[180px]" />
            <select value={segConsent} onChange={(e) => setSegConsent(e.target.value)} className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white">
              <option value="subscribed">Subscribed only</option>
              <option value="">Any consent</option>
            </select>
            <input value={segTag} onChange={(e) => setSegTag(e.target.value)} placeholder="Has tag (optional)" className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
            <button type="submit" className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">Create segment</button>
          </form>

          <div className="border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21]">
            {segments.length === 0 ? (
              <div className="p-6 text-xs text-[#8B8B94]">No segments defined yet.</div>
            ) : (
              segments.map((s) => (
                <div key={s.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="text-sm font-medium text-white">{s.name}</div>
                    <div className="font-mono text-[#71717A] mt-0.5">
                      {s.rules?.consentStatus ? `consent=${s.rules.consentStatus}` : 'any consent'} {s.rules?.tag ? `· tag=${s.rules.tag}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-mono text-white tabular-nums">{s.memberCount} contacts</span>
                    <button type="button" onClick={async () => { await apiFetch(`/api/segments/${s.id}`, { method: 'DELETE' }); await load(); }} className="text-red-400 cursor-pointer">Delete</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {sub === 'verify' && (
        <div className="space-y-4 max-w-2xl">
          <form onSubmit={handleVerifyEmail} className="flex gap-3">
            <input required value={verifyInput} onChange={(e) => setVerifyInput(e.target.value)} placeholder="address@domain.com" className="flex-1 px-3 py-2 text-sm font-mono bg-[#0B0B0C] border border-[#242429] rounded-md text-white" />
            <button type="submit" disabled={verifying} className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">
              {verifying ? 'Checking MX...' : 'Check address'}
            </button>
          </form>
          {verifyRes && (
            <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono text-white text-sm">{verifyRes.email}</span>
                <StatusLabel status={`${verifyRes.riskLevel} risk`} />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#1D1D21]">
                <div><span className="text-[#71717A] block">Syntax</span><span className="text-white">{verifyRes.syntaxValid ? 'Valid' : 'Invalid'}</span></div>
                <div><span className="text-[#71717A] block">MX records</span><span className="text-white">{verifyRes.hasMx ? `${verifyRes.mxHosts?.length} found` : 'None'}</span></div>
                <div><span className="text-[#71717A] block">Disposable</span><span className="text-white">{verifyRes.isDisposable ? 'Yes' : 'No'}</span></div>
                <div><span className="text-[#71717A] block">Role account</span><span className="text-white">{verifyRes.isRoleAccount ? 'Yes' : 'No'}</span></div>
              </div>
              {verifyRes.mxHosts?.length > 0 && (
                <div className="font-mono text-[#A1A1AA]">MX: {verifyRes.mxHosts.join(', ')} ({verifyRes.resolver})</div>
              )}
              <p className="text-[#8B8B94] leading-relaxed">{verifyRes.honestyNote}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CampaignsTab() {
  const { apiFetch, environment, activeWorkspace } = useApp();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [segments, setSegments] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [fromAddress, setFromAddress] = useState('VARKYRO <news@example.com>');
  const [subject, setSubject] = useState('');
  const [segmentId, setSegmentId] = useState('');
  const [htmlBody, setHtmlBody] = useState('<h2>Product Update</h2><p>Hi {{first_name}}, here is what shipped this week.</p>');
  const [scheduledFor, setScheduledFor] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [cRes, sRes] = await Promise.all([apiFetch('/api/campaigns'), apiFetch('/api/segments')]);
    if (cRes.ok) setCampaigns((await cRes.json()).campaigns ?? []);
    if (sRes.ok) setSegments((await sRes.json()).segments ?? []);
  }, [apiFetch, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch('/api/campaigns', {
      method: 'POST',
      body: JSON.stringify({
        name,
        fromAddress,
        subject,
        segmentId: segmentId || null,
        environment,
        htmlBody,
        scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error);
      return;
    }
    setName('');
    setSubject('');
    await load();
  };

  const act = async (id: string, action: 'send' | 'pause' | 'cancel') => {
    await apiFetch(`/api/campaigns/${id}/${action}`, { method: 'POST' });
    if (action === 'send') await apiFetch('/api/worker/drain', { method: 'POST' });
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Campaigns & Broadcasts</h1>
        <p className="text-xs text-[#8B8B94] mt-1">Only contacts with explicit <code className="text-[#D4D4D8]">subscribed</code> consent are targeted. Suppressed addresses are excluded and RFC 8058 unsubscribe headers are appended automatically.</p>
      </div>
      {error && <div className="p-3 text-xs text-red-300 border border-red-900/60 rounded-md">{error}</div>}

      <div className="grid lg:grid-cols-12 gap-6">
        <form onSubmit={handleCreate} className="lg:col-span-6 p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <h2 className="text-sm font-semibold text-white">Create draft campaign ({environment})</h2>
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Campaign name" className="w-full px-3 py-2 text-sm bg-[#050505] border border-[#242429] rounded-md text-white" />
          <div className="grid sm:grid-cols-2 gap-3">
            <input required value={fromAddress} onChange={(e) => setFromAddress(e.target.value)} placeholder="From address" className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
            <select value={segmentId} onChange={(e) => setSegmentId(e.target.value)} className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white">
              <option value="">All subscribed contacts</option>
              {segments.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.memberCount})</option>
              ))}
            </select>
          </div>
          <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject line" className="w-full px-3 py-2 text-sm bg-[#050505] border border-[#242429] rounded-md text-white" />
          <textarea required rows={6} value={htmlBody} onChange={(e) => setHtmlBody(e.target.value)} className="w-full px-3 py-2 text-xs font-mono bg-[#050505] border border-[#242429] rounded-md text-white" />
          <input type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
          <button type="submit" className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">Save draft</button>
        </form>
        <div className="lg:col-span-6 p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <h2 className="text-sm font-semibold text-white">Preview</h2>
          <SafeHtmlFrame html={htmlBody} className="w-full h-[360px]" />
        </div>
      </div>

      <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
            <tr>
              <th className="px-4 py-3 font-medium">Campaign</th>
              <th className="px-4 py-3 font-medium">Env</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium text-right">Targeted</th>
              <th className="px-4 py-3 font-medium text-right">Queued</th>
              <th className="px-4 py-3 font-medium text-right">Skipped</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1D1D21]">
            {campaigns.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-[#8B8B94]">No campaigns yet.</td></tr>
            ) : (
              campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2.5">
                    <div className="text-white font-medium">{c.name}</div>
                    <div className="text-[#71717A]">{c.subject}</div>
                  </td>
                  <td className="px-4 py-2.5 text-[#A1A1AA]">{c.environment}</td>
                  <td className="px-4 py-2.5"><StatusLabel status={c.status} /></td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{c.totalTargeted}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-white">{c.totalQueued}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#8B8B94]">{c.totalSkippedSuppressed}</td>
                  <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                    {['draft', 'paused', 'scheduled'].includes(c.status) && (
                      <button type="button" onClick={() => void act(c.id, 'send')} className="text-white hover:underline cursor-pointer">Send</button>
                    )}
                    {c.status === 'sending' && (
                      <button type="button" onClick={() => void act(c.id, 'pause')} className="text-amber-400 hover:underline cursor-pointer">Pause</button>
                    )}
                    {['draft', 'scheduled', 'paused'].includes(c.status) && (
                      <button type="button" onClick={() => void act(c.id, 'cancel')} className="text-red-400 hover:underline cursor-pointer">Cancel</button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AutomationsTab() {
  const { apiFetch, activeWorkspace, profile } = useApp();
  const [automations, setAutomations] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState('contact_created');
  const [steps, setSteps] = useState<Array<{ id: string; type: string; label: string; config: Record<string, string> }>>([
    { id: 'step-1', type: 'send_email', label: 'Send welcome email', config: { from: 'noreply@example.com', subject: 'Welcome to VARKYRO', text: 'Thanks for subscribing.' } },
  ]);

  const load = useCallback(async () => {
    const res = await apiFetch('/api/automations');
    if (res.ok) {
      const json = await res.json();
      setAutomations(json.automations ?? []);
      setRuns(json.runs ?? []);
    }
  }, [apiFetch, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const addStep = (type: string) => {
    const id = `step-${Date.now()}`;
    const defaults: Record<string, Record<string, string>> = {
      send_email: { from: 'noreply@example.com', subject: 'Follow-up', text: 'Checking in.' },
      condition: { field: 'email', operator: 'contains', value: '@' },
      delay: { minutes: '5' },
    };
    setSteps((prev) => [...prev, { id, type, label: type.replace('_', ' '), config: defaults[type] ?? {} }]);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/automations', {
      method: 'POST',
      body: JSON.stringify({ name, triggerType, steps }),
    });
    if (res.ok) {
      setName('');
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Automations & Journey Builder</h1>
        <p className="text-xs text-[#8B8B94] mt-1">Event-triggered workflows backed by the durable PostgreSQL queue with per-step execution logs.</p>
      </div>

      <form onSubmit={handleCreate} className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Workflow name" className="px-3 py-2 text-sm bg-[#050505] border border-[#242429] rounded-md text-white" />
          <select value={triggerType} onChange={(e) => setTriggerType(e.target.value)} className="px-3 py-2 text-sm bg-[#050505] border border-[#242429] rounded-md text-white">
            <option value="contact_created">Trigger: Contact created</option>
            <option value="inbound_received">Trigger: Inbound email received</option>
            <option value="message_bounced">Trigger: Message bounced</option>
            <option value="manual">Trigger: Manual test run</option>
          </select>
        </div>

        <div className="space-y-2">
          {steps.map((step, idx) => (
            <div key={step.id} className="p-3 bg-[#050505] border border-[#222226] rounded-md space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono text-white">{idx + 1}. {step.type}</span>
                <button type="button" onClick={() => setSteps((p) => p.filter((s) => s.id !== step.id))} className="text-red-400 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
              {step.type === 'send_email' && (
                <div className="grid sm:grid-cols-3 gap-2">
                  <input value={step.config['from'] || ''} onChange={(e) => setSteps((p) => p.map((s) => s.id === step.id ? { ...s, config: { ...s.config, from: e.target.value } } : s))} placeholder="From" className="px-2 py-1.5 bg-[#0B0B0C] border border-[#242429] rounded text-white" />
                  <input value={step.config['subject'] || ''} onChange={(e) => setSteps((p) => p.map((s) => s.id === step.id ? { ...s, config: { ...s.config, subject: e.target.value } } : s))} placeholder="Subject" className="px-2 py-1.5 bg-[#0B0B0C] border border-[#242429] rounded text-white" />
                  <input value={step.config['text'] || ''} onChange={(e) => setSteps((p) => p.map((s) => s.id === step.id ? { ...s, config: { ...s.config, text: e.target.value } } : s))} placeholder="Message text" className="px-2 py-1.5 bg-[#0B0B0C] border border-[#242429] rounded text-white" />
                </div>
              )}
              {step.type === 'condition' && (
                <div className="grid sm:grid-cols-3 gap-2">
                  <input value={step.config['field'] || ''} onChange={(e) => setSteps((p) => p.map((s) => s.id === step.id ? { ...s, config: { ...s.config, field: e.target.value } } : s))} placeholder="Field (e.g. email)" className="px-2 py-1.5 bg-[#0B0B0C] border border-[#242429] rounded text-white" />
                  <select value={step.config['operator'] || 'contains'} onChange={(e) => setSteps((p) => p.map((s) => s.id === step.id ? { ...s, config: { ...s.config, operator: e.target.value } } : s))} className="px-2 py-1.5 bg-[#0B0B0C] border border-[#242429] rounded text-white">
                    <option value="contains">contains</option>
                    <option value="equals">equals</option>
                    <option value="not_empty">not empty</option>
                  </select>
                  <input value={step.config['value'] || ''} onChange={(e) => setSteps((p) => p.map((s) => s.id === step.id ? { ...s, config: { ...s.config, value: e.target.value } } : s))} placeholder="Expected value" className="px-2 py-1.5 bg-[#0B0B0C] border border-[#242429] rounded text-white" />
                </div>
              )}
              {step.type === 'delay' && (
                <input type="number" min={1} max={10080} value={step.config['minutes'] || '5'} onChange={(e) => setSteps((p) => p.map((s) => s.id === step.id ? { ...s, config: { ...s.config, minutes: e.target.value } } : s))} placeholder="Minutes" className="w-40 px-2 py-1.5 bg-[#0B0B0C] border border-[#242429] rounded text-white font-mono" />
              )}
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pt-1">
            {['send_email', 'condition', 'delay'].map((t) => (
              <button key={t} type="button" onClick={() => addStep(t)} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#D4D4D8] border border-[#242429] hover:border-white rounded-md cursor-pointer">
                <Plus className="w-3 h-3" />
                <span>Add {t.replace('_', ' ')}</span>
              </button>
            ))}
          </div>
        </div>
        <button type="submit" className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">Save workflow</button>
      </form>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-white">Workflows</h2>
          <div className="border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21]">
            {automations.length === 0 ? (
              <div className="p-6 text-xs text-[#8B8B94]">No workflows yet.</div>
            ) : (
              automations.map((a) => (
                <div key={a.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="text-sm font-medium text-white">{a.name}</div>
                    <div className="font-mono text-[#71717A]">{a.triggerType} · {(a.steps ?? []).length} step(s) · {a.totalRuns} runs</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusLabel status={a.status} />
                    <button type="button" onClick={async () => { await apiFetch(`/api/automations/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: a.status === 'active' ? 'paused' : 'active' }) }); await load(); }} className="text-white underline cursor-pointer">
                      {a.status === 'active' ? 'Pause' : 'Activate'}
                    </button>
                    <button type="button" onClick={async () => { await apiFetch(`/api/automations/${a.id}/run`, { method: 'POST', body: JSON.stringify({ payload: { email: profile?.email || 'test@example.com' } }) }); await apiFetch('/api/worker/drain', { method: 'POST' }); await load(); }} className="inline-flex items-center gap-1 text-[#D4D4D8] hover:text-white cursor-pointer">
                      <Play className="w-3 h-3" />
                      <span>Run</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-white">Recent runs</h2>
          <div className="border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21] max-h-96 overflow-y-auto text-xs">
            {runs.length === 0 ? (
              <div className="p-6 text-[#8B8B94]">No execution runs yet.</div>
            ) : (
              runs.map((r) => (
                <div key={r.id} className="p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <StatusLabel status={r.status} />
                    <span className="font-mono text-[#71717A]">{formatDateTime(r.startedAt)}</span>
                  </div>
                  {(r.stepLogs ?? []).map((sl: any, idx: number) => (
                    <div key={idx} className="font-mono text-[11px] text-[#A1A1AA]">
                      [{sl.type}] {sl.status}: {sl.detail}
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function InboundTab() {
  const { apiFetch, activeWorkspace } = useApp();
  const [messages, setMessages] = useState<any[]>([]);
  const [secretConfigured, setSecretConfigured] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [testFrom, setTestFrom] = useState('sender@external.example');
  const [testTo, setTestTo] = useState('support@yourdomain.com');
  const [testSubject, setTestSubject] = useState('Inbound sandbox test');
  const [testText, setTestText] = useState('Testing inbound pipeline and automations.');

  const load = useCallback(async () => {
    const res = await apiFetch('/api/inbound');
    if (res.ok) {
      const json = await res.json();
      setMessages(json.messages ?? []);
      setSecretConfigured(Boolean(json.webhookSecretConfigured));
    }
  }, [apiFetch, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTestIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/inbound/test-ingest', {
      method: 'POST',
      body: JSON.stringify({ from: testFrom, to: testTo, subject: testSubject, text: testText }),
    });
    if (res.ok) {
      const json = await res.json();
      setSelected(json.message);
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Inbound Email & Inbox</h1>
        <p className="text-xs text-[#8B8B94] mt-1">
          Live inbound webhook: <code className="text-[#D4D4D8]">POST /v1/inbound/receive</code> ·{' '}
          {secretConfigured ? <span className="text-emerald-400">INBOUND_WEBHOOK_SECRET configured</span> : <span className="text-amber-400">Awaiting INBOUND_WEBHOOK_SECRET for external MX webhooks</span>}
        </p>
      </div>

      <form onSubmit={handleTestIngest} className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md grid sm:grid-cols-5 gap-2.5 items-end">
        <input value={testFrom} onChange={(e) => setTestFrom(e.target.value)} placeholder="From" className="px-2.5 py-2 text-xs bg-[#050505] border border-[#242429] rounded text-white font-mono" />
        <input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="To" className="px-2.5 py-2 text-xs bg-[#050505] border border-[#242429] rounded text-white font-mono" />
        <input value={testSubject} onChange={(e) => setTestSubject(e.target.value)} placeholder="Subject" className="px-2.5 py-2 text-xs bg-[#050505] border border-[#242429] rounded text-white" />
        <input value={testText} onChange={(e) => setTestText(e.target.value)} placeholder="Body text" className="px-2.5 py-2 text-xs bg-[#050505] border border-[#242429] rounded text-white" />
        <button type="submit" className="px-3 py-2 text-xs font-medium text-white border border-[#2F2F35] hover:border-white rounded cursor-pointer">Simulate sandbox inbound</button>
      </form>

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21] max-h-[520px] overflow-y-auto">
          {messages.length === 0 ? (
            <div className="p-6 text-xs text-[#8B8B94]">Inbox is empty.</div>
          ) : (
            messages.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={async () => {
                  setSelected(m);
                  if (!m.isRead) {
                    await apiFetch(`/api/inbound/${m.id}`, { method: 'PATCH', body: JSON.stringify({ isRead: true }) });
                    void load();
                  }
                }}
                className={`w-full text-left p-4 hover:bg-[#0E0E10] space-y-1 cursor-pointer ${selected?.id === m.id ? 'bg-[#111113]' : ''}`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className={`truncate ${m.isRead ? 'text-[#A1A1AA]' : 'text-white font-semibold'}`}>{m.subject}</span>
                  <span className="font-mono text-[11px] text-[#71717A] shrink-0">{formatBytes(m.sizeBytes)}</span>
                </div>
                <div className="text-[11px] font-mono text-[#71717A] truncate">From: {m.fromAddress}</div>
              </button>
            ))
          )}
        </div>
        <div className="lg:col-span-7 p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
          {!selected ? (
            <p className="text-xs text-[#8B8B94]">Select an inbound message to inspect its content and headers.</p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-[#1D1D21] pb-3">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-white">{selected.subject}</h2>
                  <div className="text-xs font-mono text-[#A1A1AA]">
                    {selected.fromAddress} → {selected.toAddress}
                  </div>
                  <div className="text-[11px] text-[#71717A]">
                    {formatDateTime(selected.receivedAt)} · Verdict: {selected.spamVerdict}
                  </div>
                </div>
                <button type="button" onClick={async () => { await apiFetch(`/api/inbound/${selected.id}`, { method: 'DELETE' }); setSelected(null); await load(); }} className="text-xs text-red-400 cursor-pointer">Delete</button>
              </div>
              {selected.htmlBody ? (
                <SafeHtmlFrame html={selected.htmlBody} className="w-full h-72" />
              ) : (
                <pre className="text-xs text-[#D4D4D8] whitespace-pre-wrap font-sans leading-relaxed">{selected.textBody}</pre>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
