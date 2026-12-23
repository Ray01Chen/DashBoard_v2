import { listOrder } from './list-order.js';
/** Administration is isolated from production editors: no report/config writes
 * occur here, and each mutation is independently authorized by the server. */
import { featurePermissionCodes, globalRoles, siteRoles } from './site-messages.js';
const grantCodes = featurePermissionCodes;
export function createSiteManagementUI({
  mount,
  api,
  getUser,
  t,
  esc,
  onNavigate,
  onAccessChange,
  confirm,
  toast,
}) {
  let view = 'sites',
    scope = 'global',
    siteFilter = '',
    membershipSite = '',
    selected = null,
    editingSite = null,
    sites = [],
    users = [],
    revision = 0,
    busy = false;
  const grantDrafts = new WeakMap();
  const system = () => getUser()?.systemRole === 'system_admin';
  const global = () => system() && scope === 'global';
  const canManageSite = () => system() || getUser()?.permissions.includes('users.manage');
  const scopeQuery = () => (system() ? '' : '?scope=site');
  const roleLabel = (role) => t('role_' + role);
  const input = (name, label, value = '', type = 'text', extra = '') =>
    `<label><span>${esc(t(label))}</span><input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  const options = (items, value) =>
    items
      .map(
        ([id, label, disabled]) =>
          `<option value="${esc(id)}"${String(id) === String(value) ? ' selected' : ''}${disabled ? ' disabled' : ''}>${esc(label)}</option>`,
      )
      .join('');
  const siteOptions = (value) =>
    options(
      sites.map((site) => [
        site.id,
        `${site.site_code} · ${site.site_name}${site.is_active ? '' : ' · ' + t('accessInactive')}`,
      ]),
      value,
    );
  const roleSelect = (name, label, roles, value, { disabled = false, blocked } = {}) =>
    `<label><span>${esc(t(label))}</span><select name="${name}"${disabled ? ' disabled' : ''}>${options(
      roles.map((role) => [role, roleLabel(role), role === blocked]),
      value,
    )}</select></label>`;
  const roleHint = (key, dynamic = false) =>
    `<p class="access-role-hint"${dynamic ? ' data-access-role-hint' : ''}${!key ? ' hidden' : ''}>${key ? esc(t(key)) : ''}</p>`;
  const grants = () =>
    `<fieldset class="access-grants"><legend>${esc(t('accessPermissions'))}</legend>${grantCodes
      .map((code) => {
        const reasonId = 'grant-reason-' + code.replace('.', '-');
        return `<label><input type="checkbox" data-grant="${code}" aria-describedby="${reasonId}"><span>${esc(t('permission_' + code.replace('.', '_')))}<small id="${reasonId}" data-grant-reason hidden></small></span></label>`;
      })
      .join('')}</fieldset>`;
  function draw() {
    const isSites = view === 'sites',
      current = selected && users.find((user) => user.id === selected),
      site = editingSite && sites.find((row) => row.id === editingSite);
    const protectedAccount = !!current?.finance_access;
    const canEditGlobal = global() && !protectedAccount;
    const lastAdmin =
      current?.system_role === 'system_admin' &&
      current.is_active &&
      users.filter((user) => user.system_role === 'system_admin' && user.is_active).length ===
        1;
    mount.innerHTML = `<div class="error-banner" data-access-error role="alert" hidden></div><div class="access-layout">
      <section class="panel access-list">
      ${
        !isSites && system() && canManageSite()
          ? `<label class="access-filter"><span>${esc(t('accessScope'))}</span><select data-access-scope>${options(
              [
                ['global', t('accessGlobalAccounts')],
                ['site', t('accessSiteUsers')],
              ],
              scope,
            )}</select></label>`
          : ''
      }
      ${!isSites && global() ? `<label class="access-filter"><span>${esc(t('accessCurrentSite'))}</span><select data-access-filter><option value="">${esc(t('accessAllUsers'))}</option>${siteOptions(siteFilter)}</select></label>` : ''}
      <div class="access-table"><table><thead><tr>${(isSites ? ['accessSiteCode', 'accessSiteName', 'accessActive', 'accessUserCount'] : ['accessUsername', 'accessDisplayName', 'accessGlobalRole', 'accessMemberships', 'accessActive']).map((key) => `<th>${esc(t(key))}</th>`).join('')}<th>${esc(t('accessActions'))}</th></tr></thead><tbody>
      ${(isSites ? sites : users).map((row) => (isSites ? `<tr><td>${esc(row.site_code)}</td><td>${esc(row.site_name)}</td><td>${esc(t(row.is_active ? 'accessActive' : 'accessInactive'))}</td><td>${row.user_count}</td><td class="access-row-actions"><button class="button" data-access-action="edit-site" data-id="${row.id}">${esc(t('accessEdit'))}</button><button class="button" data-access-action="site-users" data-id="${row.id}">${esc(t('accessViewUsers'))}</button></td></tr>` : `<tr><td>${esc(row.username)}</td><td>${esc(row.display_name)}</td><td>${esc(roleLabel(row.system_role))}</td><td>${row.memberships.map((member) => `<span class="access-membership">${esc(sites.find((site) => site.id === member.site_id)?.site_code || getUser().site?.site_code || '')} · ${esc(roleLabel(member.role))}</span>`).join('')}</td><td>${esc(t(row.is_active ? 'accessActive' : 'accessInactive'))}</td><td><div class="access-row-actions"><button class="button" data-access-action="edit-user" data-id="${esc(row.id)}">${esc(t('accessEdit'))}</button>${system() && row.is_active && !row.finance_access ? `<button class="button danger" data-access-action="deactivate-user" data-id="${esc(row.id)}">${esc(t('accessDeleteUser'))}</button>` : ''}</div></td></tr>`)).join('') || `<tr><td colspan="6">${esc(t('accessEmpty'))}</td></tr>`}
      </tbody></table></div></section>
      <section class="panel access-editor">
      ${
        isSites
          ? `<form data-access-form="site" novalidate><h2>${esc(t(site ? 'accessEditSite' : 'accessAddSite'))}</h2>${input('site_code', 'accessSiteCode', site?.site_code || '', 'text', 'maxlength="32" required')}${input('site_name', 'accessSiteName', site?.site_name || '', 'text', 'maxlength="100" required')}<label class="access-check"><input name="is_active" type="checkbox"${!site || site.is_active ? ' checked' : ''}>${esc(t('accessActive'))}</label><div class="access-row-actions"><button class="button primary" type="submit">${esc(t('accessSave'))}</button>${site ? `<button class="button" type="button" data-access-action="cancel">${esc(t('accessCancel'))}</button>` : ''}</div></form>`
          : `<form data-access-form="${current ? 'user' : 'create-user'}" novalidate><h2>${esc(t(current ? 'accessEditUser' : 'accessAddUser'))}</h2>${input('username', 'accessUsername', current?.username || '', 'text', current ? 'disabled' : 'maxlength="100" required autocomplete="off"')}${!current || (global() && !protectedAccount) ? input('display_name', 'accessDisplayName', current?.display_name || '', 'text', 'maxlength="100"') : ''}${!current || (global() && !protectedAccount) ? input('password', current ? 'accessNewPassword' : 'accessPassword', '', 'password', 'autocomplete="new-password" maxlength="200"') : ''}
      ${roleSelect('system_role', 'accessGlobalRole', globalRoles, current?.system_role || 'user', { disabled: !canEditGlobal, blocked: lastAdmin ? 'user' : undefined })}
      ${roleHint(protectedAccount ? 'errProtectedAccount' : !global() ? 'accessGlobalRoleLocked' : lastAdmin ? 'errLastAdmin' : null)}
      ${current && canEditGlobal ? `<label class="access-check"><input name="is_active" type="checkbox"${current.is_active ? ' checked' : ''}${lastAdmin ? ' disabled' : ''}>${esc(t('accessActive'))}</label>` : ''}
      ${
        !current
          ? `<label><span>${esc(t('accessCurrentSite'))}</span><select name="site_id">${siteOptions(siteFilter || getUser().site?.id || sites[0]?.id)}</select></label>${roleSelect('site_role', 'accessSiteRole', siteRoles, 'user', { blocked: system() ? undefined : 'site_admin' })}${roleHint(system() ? null : 'accessSiteAdminLocked', true)}${grants()}`
          : ''
      }
      ${!current || (global() && !protectedAccount) ? `<button class="button primary" type="submit">${esc(t('accessSave'))}</button>` : ''}
      ${current ? `<button class="button" type="button" data-access-action="cancel">${esc(t('accessAddUser'))}</button>` : ''}</form>
      ${
        current
          ? `<form data-access-form="membership" novalidate><h2>${esc(t('accessMemberships'))}</h2><label><span>${esc(t('accessCurrentSite'))}</span><select name="site_id" data-access-membership-site>${siteOptions(membershipSite || siteFilter || current.memberships[0]?.site_id || getUser().site?.id || sites[0]?.id)}</select></label>${roleSelect('role', 'accessSiteRole', siteRoles, 'user', { blocked: system() ? undefined : 'site_admin' })}${roleHint(null, true)}${grants()}<div class="access-row-actions"><button class="button primary" type="submit">${esc(t('accessGrant'))}</button><button class="button danger" type="button" data-access-action="revoke">${esc(t('accessRevoke'))}</button></div></form>`
          : ''
      }`
      }
      </section></div>`;
    if (current) updateMembershipForm();
    const create = mount.querySelector('[data-access-form="create-user"]');
    if (create) updateGrants(create);
  }
  function updateGrants(form, state) {
    if (state) grantDrafts.set(form, state);
    if (!grantDrafts.has(form)) grantDrafts.set(form, { selected: new Set(), member: true });
    const draft = grantDrafts.get(form);
    const site = sites.find(({ id }) => String(id) === form.elements.site_id.value);
    const eligible = !!site?.is_active && draft.active !== false;
    const hasAccess = !!draft.member;
    for (const box of form.querySelectorAll('[data-grant]')) {
      const code = box.dataset.grant;
      const fixed = code === 'production.read';
      let reason = null;
      if (draft.locked) reason = draft.locked;
      else if (!eligible) reason = 'accessGrantInactive';
      else if (fixed) reason = 'accessGrantFixed';
      else if (!system() && !getUser()?.permissions.includes(code))
        reason = 'accessGrantLocked';
      box.checked = eligible && ((hasAccess && fixed) || draft.selected.has(code));
      box.disabled = !!reason;
      const explanation = box.closest('label').querySelector('[data-grant-reason]');
      explanation.hidden = !reason;
      explanation.textContent = reason ? t(reason) : '';
    }
  }
  function updateMembershipForm() {
    const form = mount.querySelector('[data-access-form="membership"]');
    if (!form) return;
    const user = users.find((user) => user.id === selected),
      member = user?.memberships.find(
        (row) => String(row.site_id) === form.elements.site_id.value,
      );
    const role = user.system_role === 'system_admin' ? 'site_admin' : member?.role || 'user';
    const locked = !form.elements.site_id.value
      ? 'accessGrantInactive'
      : user.finance_access && !getUser()?.financeAccess
        ? 'errProtectedAccount'
        : !system() && !global() && role === 'site_admin'
          ? 'accessSiteAdminLocked'
          : null;
    form.elements.role.value = role;
    form.elements.role.disabled = locked || user.system_role === 'system_admin';
    updateGrants(form, {
      selected: new Set(member?.permissions),
      member: !!member,
      active: !!user.is_active,
      locked,
    });
    form.querySelector('button[type="submit"]').disabled = !!locked;
    form.querySelector('[data-access-action="revoke"]').disabled = !!locked || !member;
    setRoleHint(
      form,
      user.finance_access && !getUser()?.financeAccess
        ? 'errProtectedAccount'
        : user.system_role === 'system_admin'
          ? 'errSystemAdminScope'
          : !system() && !global()
            ? 'accessSiteAdminLocked'
            : null,
    );
  }
  function setRoleHint(form, key) {
    const hint = form.querySelector('[data-access-role-hint]');
    if (!hint) return;
    hint.textContent = key ? t(key) : '';
    hint.hidden = !key;
  }
  function error(value) {
    const box = mount.querySelector('[data-access-error]');
    if (box) {
      box.textContent = value.message;
      box.hidden = false;
    }
  }
  async function render(nextView = view) {
    view = nextView;
    const ticket = ++revision;
    mount.hidden = false;
    mount.innerHTML = `<p role="status">${esc(t('accessLoading'))}</p>`;
    try {
      if (!system() || (scope === 'site' && !canManageSite())) scope = 'global';
      const result =
        view === 'sites' || global()
          ? await api('/api/admin/sites')
          : {
              sites: getUser()
                .sites.filter((site) => site.id === getUser().site?.id)
                .map((site) => ({ ...site, is_active: 1 })),
            };
      if (ticket !== revision) return;
      sites = listOrder(result.sites);
      if (!global()) siteFilter = String(getUser().site?.id || '');
      if (view === 'users') {
        const usersQuery = system()
          ? siteFilter
            ? '?site_id=' + encodeURIComponent(siteFilter)
            : ''
          : '?scope=site';
        const result = await api('/api/admin/users' + usersQuery);
        if (ticket !== revision) return;
        users = listOrder(result.users);
      }
      draw();
    } catch (value) {
      if (ticket !== revision) return;
      mount.innerHTML = '<div class="error-banner" data-access-error role="alert"></div>';
      error(value);
    }
  }
  mount.addEventListener('change', (event) => {
    if (event.target.matches('[data-grant]')) {
      const { checked, dataset, form } = event.target;
      const { selected: grants } = grantDrafts.get(form);
      if (checked) grants.add(dataset.grant);
      else grants.delete(dataset.grant);
    }
    if (
      event.target.name === 'site_id' &&
      event.target.form.dataset.accessForm === 'create-user'
    ) {
      const form = event.target.form;
      updateGrants(form);
    }
    if (['role', 'site_role', 'system_role'].includes(event.target.name)) {
      const form = event.target.closest('form');
      if (form.elements.site_role)
        form.elements.site_role.disabled = form.elements.system_role.value === 'system_admin';
      if (form.elements.site_role) {
        const inherited = form.elements.system_role.value === 'system_admin';
        const siteRole = form.elements.site_role;
        if (inherited) {
          siteRole.dataset.previousRole ||= siteRole.value;
          siteRole.value = 'site_admin';
        } else if (siteRole.dataset.previousRole) {
          siteRole.value = siteRole.dataset.previousRole;
          delete siteRole.dataset.previousRole;
        }
        setRoleHint(
          form,
          inherited
            ? 'errSystemAdminScope'
            : !system() && !global()
              ? 'accessSiteAdminLocked'
              : null,
        );
      }
      const draft = grantDrafts.get(form);
      if (draft) updateGrants(form);
    }
    if (event.target.matches('[data-access-scope]')) {
      scope = event.target.value;
      siteFilter = '';
      membershipSite = '';
      selected = null;
      render();
    }
    if (event.target.matches('[data-access-filter]')) {
      siteFilter = event.target.value;
      selected = null;
      render();
    }
    if (event.target.matches('[data-access-membership-site]')) {
      membershipSite = event.target.value;
      updateMembershipForm();
    }
  });
  mount.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const form = event.target,
      key = form.dataset.accessForm,
      data = Object.fromEntries(new FormData(form));
    if (form.querySelector('button[type="submit"]')?.disabled) return;
    const grantValues = () => {
      const { selected: grants } = grantDrafts.get(form);
      return ['production.read', ...[...grants].filter((code) => code !== 'production.read')];
    };
    busy = true;
    mount.inert = true;
    try {
      if (key === 'site')
        await api('/api/admin/sites' + (editingSite ? '/' + editingSite : ''), {
          method: editingSite ? 'PATCH' : 'POST',
          body: JSON.stringify({ ...data, is_active: form.elements.is_active.checked }),
        });
      if (key === 'create-user')
        await api('/api/admin/users' + scopeQuery(), {
          method: 'POST',
          body: JSON.stringify({
            ...data,
            ...(data.site_id ? { site_id: Number(data.site_id) } : { site_id: undefined }),
            permissions: grantValues(),
          }),
        });
      if (key === 'user' && global() && form.elements.is_active)
        await api('/api/admin/users/' + selected, {
          method: 'PATCH',
          body: JSON.stringify({
            display_name: data.display_name,
            system_role: data.system_role,
            ...(form.elements.is_active.disabled
              ? {}
              : { is_active: form.elements.is_active.checked }),
            ...(data.password ? { password: data.password } : {}),
          }),
        });
      if (key === 'membership')
        await api(`/api/admin/users/${selected}/sites/${data.site_id}` + scopeQuery(), {
          method: 'PUT',
          body: JSON.stringify({ role: form.elements.role.value, permissions: grantValues() }),
        });
      editingSite = null;
      await onAccessChange();
      await render();
      toast(t('accessSaved'));
    } catch (value) {
      error(value);
    } finally {
      busy = false;
      mount.inert = false;
    }
  });
  mount.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-access-action]');
    if (!button || busy) return;
    const action = button.dataset.accessAction;
    if (action === 'edit-site') {
      editingSite = Number(button.dataset.id);
      draw();
    }
    if (action === 'edit-user') {
      membershipSite = '';
      selected = button.dataset.id;
      draw();
    }
    if (action === 'cancel') {
      selected = null;
      editingSite = null;
      draw();
    }
    if (action === 'site-users') {
      scope = 'global';
      siteFilter = button.dataset.id;
      selected = null;
      await onNavigate('users');
    }
    if (action === 'deactivate-user' && global() && (await confirm('accessDeleteConfirm'))) {
      busy = true;
      try {
        await api(`/api/admin/users/${button.dataset.id}`, { method: 'DELETE' });
        await onAccessChange();
        await render();
        toast(t('accessDeactivated'));
      } catch (value) {
        error(value);
      } finally {
        busy = false;
      }
    }
    if (action === 'revoke' && (await confirm('accessRevokeConfirm'))) {
      busy = true;
      try {
        const site = mount.querySelector('[data-access-form="membership"]').elements.site_id
          .value;
        await api(`/api/admin/users/${selected}/sites/${site}` + scopeQuery(), {
          method: 'DELETE',
          body: '{}',
        });
        await onAccessChange();
        selected = null;
        await render();
        toast(t('accessSaved'));
      } catch (value) {
        error(value);
      } finally {
        busy = false;
      }
    }
  });
  return {
    render,
    hide() {
      revision++;
      mount.hidden = true;
    },
    isBusy: () => busy,
  };
}
