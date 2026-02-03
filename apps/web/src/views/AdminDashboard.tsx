import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiDelete, apiFetch, apiPost, apiPut } from '../lib/api';
import {
  BoldItalicUnderlineToggles,
  BlockTypeSelect,
  CreateLink,
  InsertImage,
  ListsToggle,
  MDXEditor,
  type MDXEditorMethods,
  Separator,
  UndoRedo,
  headingsPlugin,
  imagePlugin,
  linkDialogPlugin,
  linkPlugin,
  listsPlugin,
  quotePlugin,
  thematicBreakPlugin,
  toolbarPlugin
} from '@mdxeditor/editor';

const API_URL = import.meta.env.VITE_API_URL ?? '';
const loginUrl = (returnTo: string) => `${API_URL}/auth/login?returnTo=${encodeURIComponent(returnTo)}`;

const generateCode = () => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
};

type Flow = {
  id: number;
  name: string;
  background_image: string;
  is_default: boolean;
  created_at: string;
};

type FlowStep = {
  id: number;
  flow_id: number;
  title: string;
  content: string;
  order_index: number;
  created_at: string;
};

type Invite = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  flow_id: number | null;
  flow_name: string | null;
  max_uses: number | null;
  issued_count: number;
  claimed_count: number;
  expires_at: string | null;
  all_libraries: boolean;
  library_ids: string[] | string;
  created_at: string;
  created_by: string | null;
};

type Library = {
  id: string;
  name: string;
  type: string;
};

type EditForm = {
  code: string;
  name: string;
  description: string;
  flowId: number | null;
  limitUses: boolean;
  maxUses: string;
  hasExpiry: boolean;
  expiresAt: string;
  allLibraries: boolean;
  libraryIds: string[];
};

export const AdminDashboard = () => {
  const queryClient = useQueryClient();
  const [expandedInvite, setExpandedInvite] = useState<string | null>(null);
  const [editingInvite, setEditingInvite] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: () => apiFetch<{ user: { isAdmin: boolean } | null }>('/api/me')
  });

  const isAdmin = me?.user?.isAdmin;

  const { data: invites } = useQuery({
    queryKey: ['invites'],
    queryFn: () => apiFetch<Invite[]>('/api/admin/invites'),
    enabled: Boolean(isAdmin)
  });

  const { data: libraries } = useQuery({
    queryKey: ['libraries'],
    queryFn: () => apiFetch<Library[]>('/api/admin/libraries'),
    enabled: Boolean(isAdmin)
  });

  const { data: flows } = useQuery({
    queryKey: ['flows'],
    queryFn: () => apiFetch<Flow[]>('/api/admin/flows'),
    enabled: Boolean(isAdmin)
  });

  // Flow editor state
  const [editingFlow, setEditingFlow] = useState<number | null>(null);
  const [flowForm, setFlowForm] = useState({ name: '', backgroundImage: '' });
  const [editingStep, setEditingStep] = useState<number | null>(null);
  const [stepForm, setStepForm] = useState({ title: '', content: '' });
  const stepEditorRef = useRef<MDXEditorMethods>(null);

  // Fetch flow steps when editing a flow
  const { data: flowSteps, refetch: refetchSteps } = useQuery({
    queryKey: ['flowSteps', editingFlow],
    queryFn: () => editingFlow ? apiFetch<FlowStep[]>(`/api/admin/flows/${editingFlow}/steps`) : Promise.resolve([]),
    enabled: editingFlow !== null
  });

  const [form, setForm] = useState({
    code: generateCode(),
    name: '',
    description: '',
    flowId: null as number | null,
    limitUses: false,
    maxUses: '10',
    hasExpiry: false,
    expiresAt: '',
    allLibraries: false,
    libraryIds: [] as string[]
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const validateCreateForm = () => {
    if (!form.code.trim()) {
      return 'Code is required';
    }
    if (!form.name.trim()) {
      return 'Name is required';
    }
    if (!form.flowId) {
      return 'Flow is required';
    }
    if (form.limitUses && (isNaN(Number(form.maxUses)) || Number(form.maxUses) < 1)) {
      return 'Max uses must be a positive number';
    }
    if (form.hasExpiry && !form.expiresAt) {
      return 'Expiration date is required';
    }
    return null;
  };

  const handleCreateInvite = () => {
    const error = validateCreateForm();
    if (error) {
      setCreateError(error);
      return;
    }
    createInvite.mutate();
  };

  const createInvite = useMutation({
    mutationFn: () => {
      setCreateError(null);
      const expiresAt = form.hasExpiry && form.expiresAt ? new Date(form.expiresAt).toISOString() : null;
      return apiPost('/api/admin/invites', {
        code: form.code.trim(),
        name: form.name.trim(),
        description: form.description.trim() || null,
        flowId: form.flowId,
        maxUses: form.limitUses ? Number(form.maxUses) : null,
        expiresAt,
        allLibraries: form.allLibraries,
        libraryIds: form.libraryIds
      });
    },
    onSuccess: () => {
      setCreateError(null);
      setForm({
        code: generateCode(),
        name: '',
        description: '',
        flowId: null,
        limitUses: false,
        maxUses: '10',
        hasExpiry: false,
        expiresAt: '',
        allLibraries: false,
        libraryIds: []
      });
      queryClient.invalidateQueries({ queryKey: ['invites'] });
    },
    onError: (error: Error) => {
      if (error.message.includes('code_exists')) {
        setCreateError('An invite with this code already exists');
      } else {
        setCreateError(error.message);
      }
    }
  });

  const createFlow = useMutation({
    mutationFn: (data: { name: string; backgroundImage: string }) => apiPost('/api/admin/flows', data),
    onSuccess: () => {
      setFlowForm({ name: '', backgroundImage: '' });
      queryClient.invalidateQueries({ queryKey: ['flows'] });
    }
  });

  const updateFlow = useMutation({
    mutationFn: ({ id, data }: { id: number; data: { name?: string; backgroundImage?: string } }) =>
      apiPut(`/api/admin/flows/${id}`, data),
    onSuccess: () => {
      setEditingFlow(null);
      setFlowForm({ name: '', backgroundImage: '' });
      queryClient.invalidateQueries({ queryKey: ['flows'] });
    }
  });

  const deleteFlow = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/admin/flows/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['flows'] })
  });

  // Flow step mutations
  const createStep = useMutation({
    mutationFn: ({ flowId, data }: { flowId: number; data: { title: string; content: string } }) =>
      apiPost(`/api/admin/flows/${flowId}/steps`, data),
    onSuccess: () => {
      setStepForm({ title: '', content: '' });
      refetchSteps();
    }
  });

  const updateStep = useMutation({
    mutationFn: ({ flowId, stepId, data }: { flowId: number; stepId: number; data: { title?: string; content?: string } }) =>
      apiPut(`/api/admin/flows/${flowId}/steps/${stepId}`, data),
    onSuccess: () => {
      setEditingStep(null);
      setStepForm({ title: '', content: '' });
      refetchSteps();
    }
  });

  const deleteStep = useMutation({
    mutationFn: ({ flowId, stepId }: { flowId: number; stepId: number }) =>
      apiDelete(`/api/admin/flows/${flowId}/steps/${stepId}`),
    onSuccess: () => refetchSteps()
  });

  const reorderSteps = useMutation({
    mutationFn: ({ flowId, stepIds }: { flowId: number; stepIds: number[] }) =>
      apiPut(`/api/admin/flows/${flowId}/steps/reorder`, { stepIds }),
    onSuccess: () => refetchSteps()
  });

  const moveStepUp = (stepIndex: number) => {
    if (!editingFlow || !flowSteps || stepIndex === 0) return;
    const stepIds = flowSteps.map(s => s.id);
    [stepIds[stepIndex - 1], stepIds[stepIndex]] = [stepIds[stepIndex], stepIds[stepIndex - 1]];
    reorderSteps.mutate({ flowId: editingFlow, stepIds });
  };

  const moveStepDown = (stepIndex: number) => {
    if (!editingFlow || !flowSteps || stepIndex === flowSteps.length - 1) return;
    const stepIds = flowSteps.map(s => s.id);
    [stepIds[stepIndex], stepIds[stepIndex + 1]] = [stepIds[stepIndex + 1], stepIds[stepIndex]];
    reorderSteps.mutate({ flowId: editingFlow, stepIds });
  };

  const deleteInvite = useMutation({
    mutationFn: (code: string) => apiDelete(`/api/admin/invites/${code}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invites'] })
  });

  const validateEditForm = (data: EditForm) => {
    if (!data.code.trim()) {
      return 'Code is required';
    }
    if (!data.name.trim()) {
      return 'Name is required';
    }
    if (!data.flowId) {
      return 'Flow is required';
    }
    if (data.limitUses && (isNaN(Number(data.maxUses)) || Number(data.maxUses) < 1)) {
      return 'Max uses must be a positive number';
    }
    if (data.hasExpiry && !data.expiresAt) {
      return 'Expiration date is required';
    }
    return null;
  };

  const handleUpdateInvite = (code: string, data: EditForm) => {
    const error = validateEditForm(data);
    if (error) {
      setEditError(error);
      return;
    }
    updateInvite.mutate({ code, data });
  };

  const updateInvite = useMutation({
    mutationFn: ({ code, data }: { code: string; data: EditForm }) => {
      setEditError(null);
      const expiresAt = data.hasExpiry && data.expiresAt ? new Date(data.expiresAt).toISOString() : null;
      return apiPut(`/api/admin/invites/${code}`, {
        code: data.code.trim(),
        name: data.name.trim(),
        description: data.description.trim() || null,
        flowId: data.flowId,
        maxUses: data.limitUses ? Number(data.maxUses) : null,
        expiresAt,
        allLibraries: data.allLibraries,
        libraryIds: data.libraryIds
      });
    },
    onSuccess: () => {
      setEditingInvite(null);
      setEditForm(null);
      setEditError(null);
      queryClient.invalidateQueries({ queryKey: ['invites'] });
    },
    onError: (error: Error) => {
      if (error.message.includes('code_exists')) {
        setEditError('An invite with this code already exists');
      } else {
        setEditError(error.message);
      }
    }
  });

  const startEditing = (invite: Invite) => {
    const libraryIds = Array.isArray(invite.library_ids)
      ? invite.library_ids
      : JSON.parse(invite.library_ids ?? '[]');
    setEditError(null);
    setEditingInvite(invite.code);
    setEditForm({
      code: invite.code,
      name: invite.name,
      description: invite.description ?? '',
      flowId: invite.flow_id,
      limitUses: invite.max_uses !== null,
      maxUses: invite.max_uses?.toString() ?? '10',
      hasExpiry: !!invite.expires_at,
      expiresAt: invite.expires_at ? new Date(invite.expires_at).toISOString().slice(0, 16) : '',
      allLibraries: invite.all_libraries,
      libraryIds
    });
  };

  const cancelEditing = () => {
    setEditingInvite(null);
    setEditForm(null);
    setEditError(null);
  };

  if (!me) {
    return <div className="card">Loading...</div>;
  }

  if (!isAdmin) {
    return (
      <div className="card">
        <h2>Admin access required</h2>
        <p>Sign in with an Authentik account in the admin group.</p>
        <a className="button" href={loginUrl(`${window.location.origin}/`)}>
          Sign in with Authentik
        </a>
      </div>
    );
  }

  return (
    <div className="grid">
      <section className="card">
        <h2>Create invite</h2>
        <div className="form-grid">
          <label>
            Code
            <input
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              placeholder="e.g. MYCODE123"
              style={{ fontFamily: 'monospace' }}
            />
          </label>
          <label>
            Name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            Description
            <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <label>
            Flow
            <select
              value={form.flowId ?? ''}
              onChange={(e) => setForm({ ...form, flowId: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="" disabled>Select a flow</option>
              {flows?.map((flow) => (
                <option key={flow.id} value={flow.id}>{flow.name}</option>
              ))}
            </select>
          </label>
          <div className="optional-field">
            <label className="checkbox">
              <input
                type="checkbox"
                checked={form.limitUses}
                onChange={(e) => setForm({ ...form, limitUses: e.target.checked })}
              />
              Limit uses
            </label>
            {form.limitUses && (
              <input
                type="number"
                min="1"
                value={form.maxUses}
                onChange={(e) => setForm({ ...form, maxUses: e.target.value })}
                placeholder="10"
              />
            )}
          </div>
          <div className="optional-field">
            <label className="checkbox">
              <input
                type="checkbox"
                checked={form.hasExpiry}
                onChange={(e) => setForm({ ...form, hasExpiry: e.target.checked })}
              />
              Set expiration
            </label>
            {form.hasExpiry && (
              <>
                <input
                  type="datetime-local"
                  value={form.expiresAt}
                  onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
                />
                <span className="muted">
                  Timezone: {Intl.DateTimeFormat().resolvedOptions().timeZone}
                </span>
              </>
            )}
          </div>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={form.allLibraries}
              onChange={(e) => setForm({ ...form, allLibraries: e.target.checked })}
            />
            All libraries
          </label>
        </div>
        <div className="library-list">
          {libraries?.map((lib) => (
            <label key={lib.id} className={`pill ${form.libraryIds.includes(lib.id) ? 'active' : ''}`}>
              <input
                type="checkbox"
                checked={form.libraryIds.includes(lib.id)}
                disabled={form.allLibraries}
                onChange={(e) => {
                  if (e.target.checked) {
                    setForm({ ...form, libraryIds: [...form.libraryIds, lib.id] });
                  } else {
                    setForm({ ...form, libraryIds: form.libraryIds.filter((id) => id !== lib.id) });
                  }
                }}
              />
              {lib.name}
            </label>
          ))}
        </div>
        {createError && <p className="error">{createError}</p>}
        <button className="button" onClick={handleCreateInvite} disabled={createInvite.isPending}>
          {createInvite.isPending ? 'Creating...' : 'Create invite'}
        </button>
      </section>

      <section className="card">
        <h2>Invites</h2>
        <div className="invite-list">
          {invites?.map((invite) => {
            const isExpanded = expandedInvite === invite.code;
            const libraryIds = Array.isArray(invite.library_ids)
              ? invite.library_ids
              : JSON.parse(invite.library_ids ?? '[]');
            const assignedLibraries = libraries?.filter((lib) => libraryIds.includes(lib.id)) ?? [];
            const isExpired = invite.expires_at && new Date(invite.expires_at) < new Date();

            return (
              <div key={invite.code} className={`invite-item ${isExpanded ? 'expanded' : ''}`}>
                <div
                  className="invite-header"
                  onClick={() => setExpandedInvite(isExpanded ? null : invite.code)}
                  style={{ cursor: 'pointer' }}
                >
                  <div className="invite-header-top">
                    <h3>
                      {invite.name}
                      {isExpired && <span className="badge expired">Expired</span>}
                    </h3>
                    <span className="expand-icon">{isExpanded ? '▼' : '▶'}</span>
                  </div>
                  <div className="invite-header-bottom">
                    <span className="invite-code">{invite.code}</span>
                    <span className="muted">{invite.claimed_count}/{invite.max_uses ?? '∞'}</span>
                  </div>
                </div>

                {isExpanded && editingInvite === invite.code && editForm ? (
                  <div className="invite-details invite-edit-form">
                    <div className="detail-row">
                      <label className="detail-label">Code</label>
                      <input
                        value={editForm.code}
                        onChange={(e) => setEditForm({ ...editForm, code: e.target.value.toUpperCase() })}
                        style={{ fontFamily: 'monospace' }}
                      />
                    </div>
                    <div className="detail-row">
                      <label className="detail-label">Name</label>
                      <input
                        value={editForm.name}
                        onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      />
                    </div>
                    <div className="detail-row">
                      <label className="detail-label">Description</label>
                      <input
                        value={editForm.description}
                        onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                      />
                    </div>
                    <div className="detail-row">
                      <label className="detail-label">Flow</label>
                      <select
                        value={editForm.flowId ?? ''}
                        onChange={(e) => setEditForm({ ...editForm, flowId: e.target.value ? Number(e.target.value) : null })}
                      >
                        <option value="" disabled>Select a flow</option>
                        {flows?.map((flow) => (
                          <option key={flow.id} value={flow.id}>{flow.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="detail-row optional-field">
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={editForm.limitUses}
                          onChange={(e) => setEditForm({ ...editForm, limitUses: e.target.checked })}
                        />
                        Limit uses
                      </label>
                      {editForm.limitUses && (
                        <input
                          type="number"
                          min="1"
                          value={editForm.maxUses}
                          onChange={(e) => setEditForm({ ...editForm, maxUses: e.target.value })}
                          placeholder="10"
                        />
                      )}
                    </div>
                    <div className="detail-row optional-field">
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={editForm.hasExpiry}
                          onChange={(e) => setEditForm({ ...editForm, hasExpiry: e.target.checked })}
                        />
                        Set expiration
                      </label>
                      {editForm.hasExpiry && (
                        <>
                          <input
                            type="datetime-local"
                            value={editForm.expiresAt}
                            onChange={(e) => setEditForm({ ...editForm, expiresAt: e.target.value })}
                          />
                          <span className="muted">
                            Timezone: {Intl.DateTimeFormat().resolvedOptions().timeZone}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="detail-row">
                      <label className="detail-label">Libraries</label>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={editForm.allLibraries}
                          onChange={(e) => setEditForm({ ...editForm, allLibraries: e.target.checked })}
                        />
                        All libraries
                      </label>
                      <div className="library-list">
                        {libraries?.map((lib) => (
                          <label key={lib.id} className={`pill ${editForm.libraryIds.includes(lib.id) ? 'active' : ''}`}>
                            <input
                              type="checkbox"
                              checked={editForm.libraryIds.includes(lib.id)}
                              disabled={editForm.allLibraries}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setEditForm({ ...editForm, libraryIds: [...editForm.libraryIds, lib.id] });
                                } else {
                                  setEditForm({ ...editForm, libraryIds: editForm.libraryIds.filter((id) => id !== lib.id) });
                                }
                              }}
                            />
                            {lib.name}
                          </label>
                        ))}
                      </div>
                    </div>
                    {editError && <p className="error">{editError}</p>}
                    <div className="invite-actions">
                      <button
                        className="button small"
                        onClick={() => handleUpdateInvite(invite.code, editForm)}
                        disabled={updateInvite.isPending}
                      >
                        {updateInvite.isPending ? 'Saving...' : 'Save'}
                      </button>
                      <button className="button ghost small" onClick={cancelEditing}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : isExpanded && (
                  <div className="invite-details">
                    {invite.description && (
                      <div className="detail-row">
                        <span className="detail-label">Description</span>
                        <span className="detail-value">{invite.description}</span>
                      </div>
                    )}
                    <div className="detail-row">
                      <span className="detail-label">Flow</span>
                      <span className="detail-value">
                        {invite.flow_name ? (
                          <span className="badge">{invite.flow_name}</span>
                        ) : (
                          <span className="muted">None</span>
                        )}
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Issued / Claimed</span>
                      <span className="detail-value">
                        {invite.issued_count} issued → {invite.claimed_count} claimed
                        {invite.issued_count > invite.claimed_count && (
                          <span className="muted"> ({invite.issued_count - invite.claimed_count} pending)</span>
                        )}
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Expires</span>
                      <span className={`detail-value ${isExpired ? 'expired' : ''}`}>
                        {invite.expires_at
                          ? new Date(invite.expires_at).toLocaleString()
                          : 'Never'}
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Libraries</span>
                      <span className="detail-value">
                        {invite.all_libraries ? (
                          <span className="badge">All libraries</span>
                        ) : assignedLibraries.length > 0 ? (
                          <span className="library-tags">
                            {assignedLibraries.map((lib) => (
                              <span key={lib.id} className="badge">{lib.name}</span>
                            ))}
                          </span>
                        ) : (
                          <span className="muted">None selected</span>
                        )}
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Created</span>
                      <span className="detail-value">
                        {new Date(invite.created_at).toLocaleString()}
                        {invite.created_by && <span className="muted"> by {invite.created_by}</span>}
                      </span>
                    </div>
                    <div className="invite-actions">
                      <button
                        className="button small"
                        onClick={(e) => { e.stopPropagation(); startEditing(invite); }}
                      >
                        Edit
                      </button>
                      <button
                        className="button secondary small"
                        onClick={() => navigator.clipboard.writeText(`${window.location.origin}/invite/${invite.code}`)}
                      >
                        Copy link
                      </button>
                      <a className="button secondary small" href={`/invite/${invite.code}`}>
                        Open
                      </a>
                      <button
                        className="button ghost small"
                        onClick={() => {
                          if (confirm(`Delete invite "${invite.name}"?`)) {
                            deleteInvite.mutate(invite.code);
                          }
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2>Flows</h2>
        <p className="muted">Flows define what users see when they use an invite. Each flow has ordered steps.</p>

        <div className="invite-list">
          {flows?.map((flow) => (
            <div key={flow.id} className="invite-item">
              {editingFlow === flow.id ? (
                <div className="invite-details" style={{ padding: '1rem' }}>
                  <div className="form-grid">
                    <label>
                      Name
                      <input
                        value={flowForm.name}
                        onChange={(e) => setFlowForm({ ...flowForm, name: e.target.value })}
                      />
                    </label>
                    <label>
                      Background image URL
                      <input
                        value={flowForm.backgroundImage}
                        onChange={(e) => setFlowForm({ ...flowForm, backgroundImage: e.target.value })}
                        placeholder="https://example.com/background.jpg"
                      />
                    </label>
                  </div>

                  <h3 style={{ marginTop: '1.5rem', marginBottom: '0.5rem' }}>Steps</h3>
                  <p className="muted" style={{ marginBottom: '1rem' }}>
                    Users will see these steps in order. Available widgets: `@server_url`, `@invite_code`, `@username`.
                    Use <code>[@server_url]</code> for a clickable server URL link.
                  </p>

                  <div className="step-list">
                    {flowSteps?.map((step, index) => (
                      <div key={step.id} className="step-item">
                        {editingStep === step.id ? (
                          <div className="step-edit">
                            <label>
                              Title
                              <input
                                value={stepForm.title}
                                onChange={(e) => setStepForm({ ...stepForm, title: e.target.value })}
                              />
                            </label>
                            <label>
                              Content (Markdown)
                              <MDXEditor
                                ref={stepEditorRef}
                                className="mdx-editor"
                                contentEditableClassName="mdx-content"
                                markdown={stepForm.content}
                                onChange={(value) => setStepForm({ ...stepForm, content: value })}
                                plugins={[
                                  headingsPlugin(),
                                  listsPlugin(),
                                  linkPlugin(),
                                  linkDialogPlugin(),
                                  imagePlugin(),
                                  quotePlugin(),
                                  thematicBreakPlugin(),
                                  toolbarPlugin({
                                    toolbarContents: () => (
                                      <>
                                        <UndoRedo />
                                        <Separator />
                                        <BoldItalicUnderlineToggles />
                                        <Separator />
                                        <BlockTypeSelect />
                                        <Separator />
                                        <ListsToggle />
                                        <Separator />
                                        <CreateLink />
                                        <InsertImage />
                                      </>
                                    )
                                  })
                                ]}
                              />
                            </label>
                            <div className="step-actions">
                              <button
                                className="button small"
                                onClick={() => updateStep.mutate({
                                  flowId: flow.id,
                                  stepId: step.id,
                                  data: { title: stepForm.title, content: stepForm.content }
                                })}
                                disabled={!stepForm.title || updateStep.isPending}
                              >
                                {updateStep.isPending ? 'Saving...' : 'Save step'}
                              </button>
                              <button
                                className="button ghost small"
                                onClick={() => {
                                  setEditingStep(null);
                                  setStepForm({ title: '', content: '' });
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="step-row">
                            <div className="step-order">
                              <button
                                className="order-btn"
                                onClick={() => moveStepUp(index)}
                                disabled={index === 0 || reorderSteps.isPending}
                              >
                                ▲
                              </button>
                              <span className="order-num">{index + 1}</span>
                              <button
                                className="order-btn"
                                onClick={() => moveStepDown(index)}
                                disabled={index === flowSteps.length - 1 || reorderSteps.isPending}
                              >
                                ▼
                              </button>
                            </div>
                            <div className="step-info">
                              <strong>{step.title}</strong>
                              <span className="muted">
                                {step.content ? `${step.content.slice(0, 60)}${step.content.length > 60 ? '...' : ''}` : 'No content'}
                              </span>
                            </div>
                            <div className="step-actions">
                              <button
                                className="button small secondary"
                                onClick={() => {
                                  setEditingStep(step.id);
                                  setStepForm({ title: step.title, content: step.content });
                                }}
                              >
                                Edit
                              </button>
                              <button
                                className="button small ghost"
                                onClick={() => {
                                  if (confirm(`Delete step "${step.title}"?`)) {
                                    deleteStep.mutate({ flowId: flow.id, stepId: step.id });
                                  }
                                }}
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Add new step form */}
                  {editingStep === null && (
                    <div className="add-step-form">
                      <input
                        placeholder="New step title"
                        value={stepForm.title}
                        onChange={(e) => setStepForm({ ...stepForm, title: e.target.value })}
                      />
                      <button
                        className="button small"
                        onClick={() => {
                          if (stepForm.title.trim()) {
                            createStep.mutate({
                              flowId: flow.id,
                              data: { title: stepForm.title.trim(), content: '' }
                            });
                          }
                        }}
                        disabled={!stepForm.title.trim() || createStep.isPending}
                      >
                        {createStep.isPending ? 'Adding...' : '+ Add step'}
                      </button>
                    </div>
                  )}

                  <div className="invite-actions" style={{ marginTop: '1.5rem' }}>
                    <button
                      className="button small"
                      onClick={() => updateFlow.mutate({ id: flow.id, data: { name: flowForm.name, backgroundImage: flowForm.backgroundImage } })}
                      disabled={!flowForm.name || updateFlow.isPending}
                    >
                      {updateFlow.isPending ? 'Saving...' : 'Save flow'}
                    </button>
                    <button
                      className="button ghost small"
                      onClick={() => {
                        setEditingFlow(null);
                        setEditingStep(null);
                        setFlowForm({ name: '', backgroundImage: '' });
                        setStepForm({ title: '', content: '' });
                      }}
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : (
                <div className="invite-header" style={{ cursor: 'default' }}>
                  <div className="invite-header-top">
                    <h3>{flow.name}{flow.is_default && <span className="badge" style={{ marginLeft: '0.5rem' }}>Default</span>}</h3>
                    <div className="actions">
                      <button
                        className="button small secondary"
                        onClick={() => {
                          setEditingFlow(flow.id);
                          setFlowForm({ name: flow.name, backgroundImage: flow.background_image });
                        }}
                      >
                        Edit
                      </button>
                      {!flow.is_default && (
                        <button
                          className="button small ghost"
                          onClick={() => {
                            if (confirm(`Delete flow "${flow.name}"? Its invites will also be deleted.`)) {
                              deleteFlow.mutate(flow.id);
                            }
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                  <span className="muted">Click Edit to manage steps</span>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="form-grid" style={{ marginTop: '1rem' }}>
          <label>
            New flow name
            <input
              value={flowForm.name}
              onChange={(e) => setFlowForm({ ...flowForm, name: e.target.value })}
              placeholder="e.g. Jellyfin Basics"
              disabled={editingFlow !== null}
            />
          </label>
          <button
            className="button"
            onClick={() => {
              if (flowForm.name.trim()) {
                createFlow.mutate({ name: flowForm.name.trim(), backgroundImage: '' });
              }
            }}
            disabled={!flowForm.name.trim() || editingFlow !== null || createFlow.isPending}
          >
            {createFlow.isPending ? 'Creating...' : 'Create flow'}
          </button>
        </div>
      </section>
    </div>
  );
};
