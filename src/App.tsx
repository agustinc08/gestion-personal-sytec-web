import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleHelp, LogOut, RefreshCw, User, Sun, Moon } from 'lucide-react';
import { employeesApi } from './api/employees.api';
import { licensesApi } from './api/licenses.api';
import { licenseArticlesApi } from './api/licenseArticles.api';
import { projectsApi } from './api/projects.api';
import { strikeApi } from './api/strike.api';
import { worklogsApi } from './api/worklogs.api';
import { authApi } from './api/auth.api';
import { TOKEN_KEY } from './api/client';
import { announcementsApi } from './api/announcements.api';
import { dependenciesApi } from './api/dependencies.api';
import { secondaryWorkItemsApi } from './api/secondaryWorkItems.api';
const AdminDashboard = React.lazy(() => import('./components/AdminDashboard'));
const EmployeeDashboard = React.lazy(() => import('./components/EmployeeDashboard'));
import LoginScreen from './components/LoginScreen';
import NotificationBell from './components/NotificationBell';
import GlobalSearch from './components/GlobalSearch';
import HelpPanel from './components/HelpPanel';
import AnnouncementBanner from './components/AnnouncementBanner';
import { APP_NAME, APP_UPDATED_AT, APP_VERSION } from './config/app';
import { Announcement, CreateEmployeePayload, DailyAttendance, Dependency, Employee, LicenseArticle, LicenseRequest, LicenseRule, Project, ProjectUpdate, SecondaryWorkItem, StrikeConfig, UpdateEmployeePayload, WorkLog } from './types';
import RequiredPasswordChange from './components/RequiredPasswordChange';
import { getInitialTheme, nextTheme, persistTheme } from './utils/theme';
import { dashboardV2Api } from './api/v2.api';

function SessionAvatar({ src, name }: { src?: string; name: string }) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => setImageFailed(false), [src]);

  if (!src || imageFailed) {
    return (
      <div className="w-10 h-10 bg-rose-700/85 rounded-xl text-white shadow-inner flex items-center justify-center shrink-0">
        <User className="w-5 h-5 text-white" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`Foto de perfil de ${name}`}
      className="w-10 h-10 rounded-xl object-cover bg-slate-800 border border-slate-700 shadow-inner shrink-0"
      onError={() => setImageFailed(true)}
    />
  );
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  useEffect(() => persistTheme(theme), [theme]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [workLogs, setWorkLogs] = useState<WorkLog[]>([]);
  const [dailyAttendances, setDailyAttendances] = useState<DailyAttendance[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [secondaryWorkItems, setSecondaryWorkItems] = useState<SecondaryWorkItem[]>([]);
  const [licenseRequests, setLicenseRequests] = useState<LicenseRequest[]>([]);
  const [licenseRules, setLicenseRules] = useState<LicenseRule[]>([]);
  const [licenseArticles, setLicenseArticles] = useState<LicenseArticle[]>([]);
  const [strikeConfig, setStrikeConfig] = useState<StrikeConfig>({ nextDate: '', nextCoverEmployeeId: '', lastDate: '', lastCoverEmployeeId: '', notes: '' });
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [remindedEmpIds, setRemindedEmpIds] = useState<string[]>([]);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [initialFetchDone, setInitialFetchDone] = useState(false);
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [adminSummary, setAdminSummary] = useState<any>(null);
  const [employeeSummary, setEmployeeSummary] = useState<any>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshInFlight = useRef(false);
  const sessionCheckStarted = useRef(false);

  const refreshData = useCallback(async (user = currentUser, options: { silent?: boolean; scope?: 'all' | 'employees' | 'projects' | 'secondary' | 'licenses' | 'workLogs' | 'dashboard' | 'attendance' | 'config' } = {}) => {
    if (!user || refreshInFlight.current) return;
    refreshInFlight.current = true;
    if (!options.silent) setIsRefreshing(true);
    try {
      const isAdmin = user.role === 'ADMIN';
      const scope = options.scope || 'all';
      const wants = (...domains: string[]) => scope === 'all' || domains.includes(scope);
      const today = new Date();
      const requests: Record<string, Promise<any> | null> = {
        employees: (wants('employees') || (scope === 'licenses' && isAdmin)) ? (isAdmin ? employeesApi.options() : employeesApi.me().then((me) => [me])) : null,
        projects: wants('projects', 'workLogs') ? projectsApi.options() : null,
        secondary: wants('secondary') ? secondaryWorkItemsApi.options().catch(() => []) : null,
        licenses: wants('licenses') ? (isAdmin ? licensesApi.page({ page: 1, pageSize: 50, status: 'pendiente' }) : licensesApi.myPage({ page: 1, pageSize: 25 })) : null,
        dashboard: wants('dashboard', 'employees', 'projects', 'licenses', 'workLogs') ? (isAdmin ? dashboardV2Api.summary() : dashboardV2Api.employeeSummary()) : null,
        attendance: wants('attendance') && !isAdmin ? worklogsApi.attendance({ year: today.getFullYear(), month: today.getMonth() + 1 }) : null,
        rules: scope === 'all' || scope === 'config' ? licensesApi.rules() : null,
        articles: (scope === 'all' || scope === 'config') && isAdmin ? licenseArticlesApi.all(true).catch(() => []) : null,
        strike: scope === 'all' || scope === 'config' ? strikeApi.config() : null,
        dependencies: (scope === 'all' || scope === 'config') && isAdmin ? dependenciesApi.all() : null,
        announcements: scope === 'all' ? announcementsApi.active().catch(() => []) : null,
      };
      const results = await Promise.all(Object.entries(requests).map(async ([key, request]) => {
        if (!request) return { key, skipped: true as const };
        try { return { key, value: await request }; }
        catch (error) { return { key, error }; }
      }));
      const values = Object.fromEntries(results.filter((result): result is { key: string; value: any } => 'value' in result).map(({ key, value }) => [key, value]));
      const failures = results.filter((result): result is { key: string; error: unknown } => 'error' in result);
      const authRelatedFailure = failures.some(({ error }: any) => [401, 403].includes(error?.response?.status));
      if (authRelatedFailure) {
        try {
          await authApi.me();
        } catch (error: any) {
          if (error?.response?.status === 401 || error?.response?.status === 403) {
            authApi.logout();
            setCurrentUser(null);
            setLoadError(null);
            throw error;
          }
        }
      }
      const labels: Record<string, string> = { employees: 'perfil', projects: 'proyectos', licenses: 'licencias', dashboard: 'resumen', attendance: 'asistencia', rules: 'configuración', dependencies: 'dependencias' };
      setLoadError(failures.length
        ? `La sesión sigue activa, pero no se pudieron cargar ${failures.map(({ key }) => labels[key] || key).join(', ')}. Podés reintentar.`
        : null);
      if ('employees' in values) setEmployees(values.employees);
      if ('projects' in values) setProjects(values.projects);
      if ('secondary' in values) setSecondaryWorkItems(values.secondary);
      if ('licenses' in values) setLicenseRequests(values.licenses.items);
      if ('dashboard' in values) {
        const dashboard = values.dashboard;
        const workLogRows = isAdmin
          ? (dashboard.latestWorkLogsByEmployee || []).flatMap((row: any) => row.workLog ? [{ ...row.workLog, employeeId: row.employeeId }] : [])
          : dashboard.recentWorkLogs || [];
        setWorkLogs(workLogRows);
        setAdminSummary(isAdmin ? dashboard : null);
        setEmployeeSummary(isAdmin ? null : dashboard);
      }
      if ('attendance' in values) setDailyAttendances(values.attendance);
      if ('rules' in values) setLicenseRules(values.rules);
      if ('articles' in values) setLicenseArticles(values.articles);
      if ('strike' in values) setStrikeConfig(values.strike);
      if ('dependencies' in values) setDependencies(values.dependencies);
      if ('announcements' in values) setAnnouncements(values.announcements);
      window.dispatchEvent(new CustomEvent('sytec:refreshed', { detail: { scope } }));
    } finally {
      refreshInFlight.current = false;
      if (!options.silent) setIsRefreshing(false);
    }
  }, [currentUser]);
  const verifySession = useCallback(async () => {
    try {
      const user = await authApi.me();
      setCurrentUser(user);
      setSessionCheckFailed(false);
      if (!user.mustChangePassword) await refreshData(user);
    } catch (error: any) {
      const status = error?.response?.status;
      if (status === 401 || status === 403) {
        authApi.logout();
        setCurrentUser(null);
        setSessionCheckFailed(false);
        setLoadError(null);
      } else if (localStorage.getItem(TOKEN_KEY)) {
        setSessionCheckFailed(true);
        setLoadError('No se pudo verificar la sesión. La sesión guardada se conserva; reintentá la conexión.');
      }
    } finally {
      setInitialFetchDone(true);
    }
  }, [refreshData]);
  useEffect(() => {
    if (sessionCheckStarted.current) return;
    sessionCheckStarted.current = true;
    void verifySession();
  }, [verifySession]);
  useEffect(() => {
    if (!currentUser) return;
    const refresh = () => { void refreshData(undefined, { silent: true, scope: 'dashboard' }); };
    window.addEventListener('sytec:refresh', refresh);
    const intervalId = window.setInterval(refresh, 60000);
    return () => {
      window.removeEventListener('sytec:refresh', refresh);
      window.clearInterval(intervalId);
    };
  }, [currentUser, refreshData]);

  const normalizedNumber = (value: unknown) => {
    const numeric = Number(value) || 0;
    return Object.is(numeric, -0) ? 0 : numeric;
  };

  const processedEmployees = useMemo(() => {
    return employees.map((emp) => ({
      ...emp,
      guardiasDone: normalizedNumber(emp.guardiasDone),
      licenseDaysTaken: normalizedNumber(emp.licenseDaysTaken),
      totalLicenseDays: normalizedNumber(emp.totalLicenseDays),
    }));
  }, [employees]);

  const currentEmployee = processedEmployees.find((e) => e.id === currentUser?.employeeId) || processedEmployees[0] || null;
  const currentRole = currentUser?.role === 'ADMIN' ? 'admin' : 'employee';
  const appIconUrl = `${import.meta.env.BASE_URL || '/'}icon.svg`;

  const handleLogin = async (cuil: string, password: string) => {
    const session = await authApi.login(cuil, password);
    setCurrentUser(session.user);
    setSessionCheckFailed(false);
    if (!session.user.mustChangePassword) await refreshData(session.user);
    return session.user;
  };

  const cleanPayload = <T extends Record<string, unknown>>(payload: T): T => Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined && value !== '' && value !== null),
  ) as T;

  const cleanEmployeeUpdatePayload = (employee: Partial<Employee>, options: { includeAvatar?: boolean } = {}): UpdateEmployeePayload => {
    const password = employee.password?.trim();
    return cleanPayload({
      name: employee.name,
      email: employee.email,
      ...(options.includeAvatar ? { avatar: employee.avatar } : {}),
      dependency: employee.dependency,
      dependencyId: employee.dependencyId,
      position: employee.position,
      cuil: employee.cuil,
      totalLicenseDays: employee.totalLicenseDays,
      strikeDutyOrder: employee.strikeDutyOrder,
      remoteDaysAssigned: employee.remoteDaysAssigned,
      mustChangePassword: employee.mustChangePassword,
      isAdmin: employee.isAdmin,
      ...(password ? { password } : {}),
    });
  };

  const handleUpdateEmployee = async (updatedEmp: Employee) => {
    const selfProfilePayload: UpdateEmployeePayload = cleanPayload({
      name: updatedEmp.name,
      email: updatedEmp.email,
      ...(updatedEmp.password?.trim() ? { password: updatedEmp.password.trim() } : {}),
    });
    const shouldUseAdminUpdate = currentUser?.role === 'ADMIN';
    const saved = updatedEmp.id === currentUser?.employeeId && !shouldUseAdminUpdate
      ? await employeesApi.updateMe(selfProfilePayload)
      : await employeesApi.update(updatedEmp.id, cleanEmployeeUpdatePayload(updatedEmp));
    setEmployees((prev) => prev.map((emp) => (emp.id === saved.id ? saved : emp)));
    void refreshData(undefined, { silent: true, scope: 'employees' });
    if (saved.id === currentUser?.employeeId) {
      setCurrentUser((prev: any) => prev ? { ...prev, email: saved.email } : prev);
    }
    return saved;
  };

  const cleanWorkLogTimePayload = <T extends Partial<WorkLog>>(payload: T): T => {
    const cleaned = { ...payload };
    if (cleaned.entryTime === '') delete cleaned.entryTime;
    if (cleaned.exitTime === '') delete cleaned.exitTime;
    return cleaned;
  };

  const handleAddWorkLog = async (newLogData: Omit<WorkLog, 'id'>) => {
    const saved = await worklogsApi.create(cleanWorkLogTimePayload(newLogData));
    setWorkLogs((prev) => [saved, ...prev]);
    void refreshData(undefined, { silent: true, scope: 'workLogs' });
    return saved;
  };

  const handleSaveAttendance = async (payload: Partial<DailyAttendance> & { date: string }) => {
    const saved = await worklogsApi.saveAttendance(payload);
    setDailyAttendances((prev) => [saved, ...prev.filter((row) => !(row.employeeId === saved.employeeId && String(row.date).slice(0, 10) === String(saved.date).slice(0, 10)))]);
    void refreshData(undefined, { silent: true, scope: 'attendance' });
    return saved;
  };

  const handleUpdateWorkLog = async (id: string, payload: Partial<WorkLog>) => {
    const saved = await worklogsApi.update(id, cleanWorkLogTimePayload(payload));
    setWorkLogs((prev) => prev.map((log) => log.id === saved.id ? saved : log));
    void refreshData(undefined, { silent: true, scope: 'workLogs' });
    return saved;
  };

  const handleAddLicenseRequest = async (newReqData: Omit<LicenseRequest, 'id' | 'status' | 'dateRequested'>) => {
    const { certificateName: _ignoredCertificateName, ...payload } = newReqData;
    const saved = await licensesApi.create(payload);
    setLicenseRequests((prev) => [saved, ...prev]);
    void refreshData(undefined, { silent: true, scope: 'licenses' });
    return saved;
  };

  const handleUploadLicenseCertificate = async (id: string, file: File) => {
    const saved = await licensesApi.uploadCertificate(id, file);
    setLicenseRequests((prev) => prev.map((row) => row.id === saved.id ? saved : row));
    void refreshData(undefined, { silent: true, scope: 'licenses' });
    return saved;
  };

  const handleAddProject = async (newProjData: Omit<Project, 'id' | 'status'>) => {
    const saved = await projectsApi.create(newProjData);
    setProjects((prev) => [...prev, saved]);
    void refreshData(undefined, { silent: true, scope: 'projects' });
  };

  const handleUpdateProject = async (updatedProj: Project) => {
    const payload = {
      name: updatedProj.name,
      description: updatedProj.description,
      requesterDependency: updatedProj.requesterDependency,
      assignedEmployeeIds: updatedProj.assignedEmployeeIds,
      status: updatedProj.status,
      ownerId: updatedProj.ownerId,
      year: updatedProj.year,
      difficulty: updatedProj.difficulty,
      deadline: updatedProj.deadline,
      repositoryApiUrl: updatedProj.repositoryApiUrl,
      repositoryWebUrl: updatedProj.repositoryWebUrl,
      branch: updatedProj.branch,
      techStack: updatedProj.techStack,
      notes: updatedProj.notes,
      needsRedesign: updatedProj.needsRedesign,
      needsRework: updatedProj.needsRework,
    };
    const saved = await projectsApi.update(updatedProj.id, payload);
    setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    void refreshData(undefined, { silent: true, scope: 'projects' });
    return saved;
  };

  const handleAddProjectUpdate = async (projectId: string, update: string | (Partial<ProjectUpdate> & { content: string })) => {
    const payload = typeof update === 'string' ? { content: update } : update;
    const saved = await projectsApi.addUpdate(projectId, {
      ...payload,
      authorName: currentUser?.role === 'ADMIN' ? 'Administración' : currentEmployee?.name || 'Empleado',
    });
    setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    void refreshData(undefined, { silent: true, scope: 'projects' });
    return saved;
  };

  const handleDeleteProject = async (id: string) => {
    await projectsApi.remove(id);
    setProjects((prev) => prev.filter((project) => project.id !== id));
    void refreshData(undefined, { silent: true, scope: 'projects' });
  };

  const handleAddDeployment = async (projectId: string, payload: any) => {
    const deployment = await projectsApi.addDeployment(projectId, payload);
    setProjects((prev) => prev.map((project) => (
      project.id === projectId
        ? { ...project, deployments: [deployment, ...(project.deployments || [])] }
        : project
    )));
    return deployment;
  };

  const handleAddManualLicense = async (reqData: Omit<LicenseRequest, 'id' | 'status' | 'dateRequested'> & { status: 'pendiente' | 'aprobado' }) => {
    const saved = await licensesApi.create(reqData);
    setLicenseRequests((prev) => [saved, ...prev]);
    void refreshData(undefined, { silent: true, scope: 'licenses' });
  };

  const handleAddEmployee = async (empData: CreateEmployeePayload) => {
    const saved = await employeesApi.create(empData);
    setEmployees((prev) => [...prev, saved]);
    void refreshData(undefined, { silent: true, scope: 'employees' });
    return saved;
  };

  const handleCreateDependency = async (payload: Partial<Dependency> & { name: string }) => {
    await dependenciesApi.create(payload); setDependencies(await dependenciesApi.all());
  };
  const handleUpdateDependency = async (id: string, payload: Partial<Dependency>) => {
    await dependenciesApi.update(id, payload); setDependencies(await dependenciesApi.all()); await refreshData(undefined, { scope: 'employees' });
  };
  const handleRemoveDependency = async (id: string) => {
    await dependenciesApi.remove(id); setDependencies(await dependenciesApi.all());
  };

  const handleApproveRejectRequest = async (reqId: string, targetStatus: 'aprobado' | 'rechazado') => {
    const saved = targetStatus === 'aprobado' ? await licensesApi.approve(reqId) : await licensesApi.reject(reqId);
    setLicenseRequests((prev) => prev.map((req) => (req.id === saved.id ? saved : req)));
    void refreshData(undefined, { silent: true, scope: 'licenses' });
  };

  const handleUpdateLicenseRequest = async (updatedReq: LicenseRequest) => {
    const saved = await licensesApi.update(updatedReq.id, updatedReq);
    setLicenseRequests((prev) => prev.map((req) => (req.id === saved.id ? saved : req)));
    void refreshData(undefined, { silent: true, scope: 'licenses' });
  };

  const handleDeleteLicenseRequest = async (id: string) => {
    await licensesApi.remove(id);
    setLicenseRequests((prev) => prev.filter((req) => req.id !== id));
    void refreshData(undefined, { silent: true, scope: 'licenses' });
  };

  const handleClearLicenses = async () => {
    await licensesApi.clear();
    setLicenseRequests([]);
    void refreshData(undefined, { silent: true, scope: 'licenses' });
  };

  const handleCreateLicenseArticle = async (payload: Partial<LicenseArticle>) => {
    const saved = await licenseArticlesApi.create(payload);
    setLicenseArticles((prev) => [...prev, saved]);
    return saved;
  };

  const handleUpdateLicenseArticle = async (id: string, payload: Partial<LicenseArticle>) => {
    const saved = await licenseArticlesApi.update(id, payload);
    setLicenseArticles((prev) => prev.map((article) => (article.id === saved.id ? saved : article)));
    return saved;
  };

  const handleUploadLicenseTemplate = async (id: string, file: File) => {
    const saved = await licenseArticlesApi.uploadTemplate(id, file);
    setLicenseArticles((prev) => prev.map((article) => (article.id === saved.id ? saved : article)));
    return saved;
  };

  const handleAddLicenseArticleField = async (articleId: string, payload: any) => {
    const saved = await licenseArticlesApi.addField(articleId, payload);
    setLicenseArticles((prev) => prev.map((article) => (
      article.id === articleId ? { ...article, fields: [...(article.fields || []), saved] } : article
    )));
    return saved;
  };

  const handleGenerateLicensePdf = async (licenseId: string, values: Record<string, string>) => {
    const blob = await licenseArticlesApi.renderLicensePdf(licenseId, values);
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    return url;
  };

  const handleGenerateArticlePdf = async (articleId: string, values: Record<string, string>) => {
    const blob = await licenseArticlesApi.renderArticlePdf(articleId, values);
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    return url;
  };

  const handleDeleteEmployee = async (id: string) => {
    await employeesApi.remove(id);
    setEmployees((prev) => prev.filter((emp) => emp.id !== id));
    void refreshData(undefined, { silent: true, scope: 'employees' });
  };

  const handleUpdateAvatar = async (employeeId: string, avatarUrl: string | File) => {
    const emp = employees.find((e) => e.id === employeeId);
    if (!emp) return;
    const saved = avatarUrl instanceof File
      ? (employeeId === currentUser?.employeeId && currentUser?.role !== 'ADMIN'
        ? await employeesApi.uploadMyAvatar(avatarUrl)
        : await employeesApi.uploadAvatar(employeeId, avatarUrl))
      : await employeesApi.update(employeeId, cleanEmployeeUpdatePayload({ avatar: avatarUrl }, { includeAvatar: true }));
    setEmployees((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
    return saved;
  };

  const handleResetGuardias = async (employeeId: string) => {
    const saved = await employeesApi.resetGuardias(employeeId);
    setEmployees((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
    await refreshData(undefined, { scope: 'employees' });
    return saved;
  };
  const handleAdjustCompensatoryDays = async (employeeId: string, days: number) => {
    const saved = await employeesApi.adjustCompensatoryDays(employeeId, days);
    setEmployees((prev) => prev.map((item) => item.id === saved.id ? saved : item));
    void refreshData(undefined, { silent: true, scope: 'employees' });
    return saved;
  };

  const handleUpdateStrikeConfig = async (newConfig: StrikeConfig) => {
    const saved = await strikeApi.updateConfig(newConfig);
    setStrikeConfig(saved);
    void refreshData(undefined, { silent: true, scope: 'dashboard' });
  };

  const handleSwapStrikeDutyOrders = async (empIdA: string, empIdB: string) => {
    const empA = employees.find((e) => e.id === empIdA);
    const empB = employees.find((e) => e.id === empIdB);
    if (!empA || !empB) return;
    const [savedA, savedB] = await Promise.all([
      employeesApi.update(empA.id, cleanEmployeeUpdatePayload({ ...empA, strikeDutyOrder: empB.strikeDutyOrder })),
      employeesApi.update(empB.id, cleanEmployeeUpdatePayload({ ...empB, strikeDutyOrder: empA.strikeDutyOrder })),
    ]);
    setEmployees((prev) => prev.map((emp) => (emp.id === savedA.id ? savedA : emp.id === savedB.id ? savedB : emp)));
    void refreshData(undefined, { silent: true, scope: 'employees' });
  };

  const handleLogout = () => {
    authApi.logout();
    setCurrentUser(null);
    setSessionCheckFailed(false);
    setLoadError(null);
    setEmployees([]);
    setProjects([]);
    setWorkLogs([]);
    setDailyAttendances([]);
    setLicenseRequests([]);
    setSecondaryWorkItems([]);
    setEmployeeSummary(null);
    setAdminSummary(null);
  };

  const handleChangePassword = async (currentPassword: string, newPassword: string) => {
    await authApi.changePassword(currentPassword, newPassword);
    const user = await authApi.me();
    setCurrentUser(user);
    if (!user.mustChangePassword) await refreshData(user);
  };

  if (!initialFetchDone) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-white text-center selection:bg-slate-800">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 max-w-sm w-full shadow-2xl flex flex-col items-center gap-6 animate-fade-in">
          <RefreshCw className="w-8 h-8 animate-spin text-rose-500" />
          <div>
            <h1 className="text-sm font-black tracking-wider text-slate-300 uppercase mb-1">Conexión del Servidor</h1>
            <p className="text-xs text-slate-400">Sincronizando API y base de datos...</p>
          </div>
        </div>
      </div>
    );
  }

  if (currentUser?.mustChangePassword) {
    return <RequiredPasswordChange onChange={handleChangePassword} onLogout={handleLogout} />;
  }

  if (sessionCheckFailed && !currentUser) {
    return <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6"><section className="max-w-md space-y-4 rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm"><h1 className="text-lg font-bold text-slate-900">No se pudo verificar la sesión</h1><p role="alert" className="text-sm text-slate-600">{loadError}</p><button type="button" onClick={() => { setInitialFetchDone(false); void verifySession(); }} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Reintentar</button></section></main>;
  }

  if (!currentUser) {
    return <LoginScreen onLogin={handleLogin} loadError={loadError} setLoadError={setLoadError} />;
  }

  if (!currentEmployee) {
    return <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6"><section className="max-w-md space-y-4 rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm"><h1 className="text-lg font-bold text-slate-900">Sesión iniciada</h1><p role="alert" className="text-sm text-slate-600">{loadError || 'No se pudo cargar el perfil del empleado.'}</p><div className="flex justify-center gap-3"><button type="button" onClick={() => void refreshData(currentUser)} disabled={isRefreshing} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">Reintentar</button><button type="button" onClick={handleLogout} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold">Cerrar sesión</button></div></section></main>;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col antialiased selection:bg-slate-800 selection:text-white pb-12">
      <div className="bg-slate-900 text-white p-3.5 sm:px-8 border-b border-slate-850 shadow-md">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SessionAvatar src={currentEmployee.avatar} name={currentEmployee.name} />
            <div className="text-center sm:text-left">
              <h1 className="text-sm font-black tracking-tight flex flex-wrap items-center justify-center sm:justify-start gap-2">
                Sesión iniciada: <span className="text-indigo-300 font-bold">{currentEmployee.name}</span>
                <span className={`font-mono text-[9px] uppercase font-bold px-2 py-0.5 rounded border ${currentEmployee.isAdmin ? 'bg-red-500/25 border-red-500/30 text-rose-300' : 'bg-emerald-500/25 border-emerald-500/30 text-emerald-300'}`}>
                  {currentEmployee.isAdmin ? 'Prosecretaría Administrativa / Dirección' : `Agente: ${currentEmployee.position || 'Oficial'}`}
                </span>
              </h1>
              <p className="text-[10px] text-slate-400 mt-0.5 sm:mt-0">CUIL de Acceso: <span className="font-mono">{currentEmployee.cuil}</span> | Dependencia: {currentEmployee.dependency}</p>
            </div>
          </div>
          <div className="relative flex w-full min-w-0 flex-wrap items-center justify-end gap-3 sm:w-auto">
            <GlobalSearch />
            <button type="button" onClick={() => setHelpOpen(true)} className="rounded-xl border border-slate-700 bg-slate-800 p-2.5" title="Ayuda"><CircleHelp className="h-4 w-4" /></button>
            <NotificationBell refreshKey={currentUser?.id} />
            <button type="button" onClick={() => setTheme((value) => nextTheme(value))} title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'} aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-bold text-white">{theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}<span>{theme === 'dark' ? 'Claro' : 'Oscuro'}</span></button>
            <button onClick={handleLogout} className="px-4 py-2 bg-slate-800 hover:bg-rose-700 hover:text-white text-slate-100 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shadow-sm border border-slate-700">
              <LogOut className="w-4 h-4" /> Cerrar sesión
            </button>
          </div>
        </div>
      </div>

      {loadError && <div role="alert" className="flex flex-wrap items-center justify-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"><span>{loadError}</span><button type="button" onClick={() => void refreshData(currentUser)} disabled={isRefreshing} className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-3 py-1.5 font-semibold disabled:opacity-60"><RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />Reintentar</button></div>}

      <header className="bg-white border-b border-gray-200 py-6 px-4 md:px-8 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-slate-950 p-2 rounded-2xl text-white shadow-md"><img src={appIconUrl} alt="Gestión SyTec" className="h-8 w-8 rounded-xl" /></div>
            <div>
              <h1 className="text-xl font-bold text-gray-900 tracking-tight">Área de Desarrollo</h1>
              <span className="text-xs text-slate-500 font-medium font-sans">Poder Judicial de la Nación - Secretaría de Informática - Oficina de Sistemas y Tecnología (SyTec)</span>
            </div>
          </div>
          <div className="px-3 py-1.5 rounded-lg flex items-center gap-2 border bg-emerald-50 text-emerald-700 border-emerald-200/80 font-semibold text-xs font-mono">
            <RefreshCw className="w-3.5 h-3.5 text-emerald-600" />
            <span>API PostgreSQL Sincronizada</span>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 md:px-8 py-8 flex-1 w-full">
        <AnnouncementBanner items={announcements} onRefresh={() => announcementsApi.active().then(setAnnouncements)} />
        <Suspense fallback={<div role="status" className="py-12 text-center text-sm text-slate-500">Cargando panel...</div>}>
        {currentRole === 'admin' ? (
          <AdminDashboard
            employees={processedEmployees}
            workLogs={workLogs}
            dailyAttendances={dailyAttendances}
            projects={projects}
            secondaryWorkItems={secondaryWorkItems}
            licenseRequests={licenseRequests}
            summary={adminSummary}
            licenseRules={licenseRules}
            licenseArticles={licenseArticles}
            dependencies={dependencies}
            onCreateDependency={handleCreateDependency}
            onUpdateDependency={handleUpdateDependency}
            onRemoveDependency={handleRemoveDependency}
            strikeConfig={strikeConfig}
            currentAdmin={currentEmployee}
            onUpdateStrikeConfig={handleUpdateStrikeConfig}
            onApproveRejectRequest={handleApproveRejectRequest}
            onAddProject={handleAddProject}
            onUpdateProject={handleUpdateProject}
            onDeleteProject={handleDeleteProject}
            onAddProjectUpdate={handleAddProjectUpdate}
            onAddDeployment={handleAddDeployment}
            onAddManualLicense={handleAddManualLicense}
            onAddEmployee={handleAddEmployee}
            onUpdateEmployee={handleUpdateEmployee}
            onUpdateAvatar={handleUpdateAvatar}
            onSwapStrikeDutyOrders={handleSwapStrikeDutyOrders}
            onDeleteEmployee={handleDeleteEmployee}
            onUpdateLicenseRequest={handleUpdateLicenseRequest}
            onDeleteLicenseRequest={handleDeleteLicenseRequest}
            onClearLicenses={handleClearLicenses}
            onResetGuardias={handleResetGuardias}
            onAdjustCompensatoryDays={handleAdjustCompensatoryDays}
            onCreateLicenseArticle={handleCreateLicenseArticle}
            onUpdateLicenseArticle={handleUpdateLicenseArticle}
            onUploadLicenseTemplate={handleUploadLicenseTemplate}
            onAddLicenseArticleField={handleAddLicenseArticleField}
            onGenerateLicensePdf={handleGenerateLicensePdf}
            onGenerateArticlePdf={handleGenerateArticlePdf}
            remindedEmpIds={remindedEmpIds}
            setRemindedEmpIds={setRemindedEmpIds}
            onRefresh={() => refreshData()}
          />
        ) : (
          <EmployeeDashboard
            employee={currentEmployee}
            employees={processedEmployees}
            workLogs={workLogs}
            dailyAttendances={dailyAttendances}
            projects={projects}
            secondaryWorkItems={secondaryWorkItems}
            licenseRequests={licenseRequests}
            summary={employeeSummary}
            licenseRules={licenseRules}
            strikeConfig={strikeConfig}
            onAddWorkLog={handleAddWorkLog}
            onUpdateWorkLog={handleUpdateWorkLog}
            onSaveAttendance={handleSaveAttendance}
            onUpdateProject={handleUpdateProject}
            onAddProjectUpdate={handleAddProjectUpdate}
            onAddLicenseRequest={handleAddLicenseRequest}
            onUploadLicenseCertificate={handleUploadLicenseCertificate}
            onDeleteLicenseRequest={handleDeleteLicenseRequest}
            onUpdateAvatar={handleUpdateAvatar}
            onUpdateEmployee={handleUpdateEmployee}
            onChangePassword={handleChangePassword}
            remindedEmpIds={remindedEmpIds}
            onRefresh={() => refreshData()}
          />
        )}
        </Suspense>
      </main>
      <footer className="text-center text-xs text-gray-400 mt-12 py-6 border-t font-mono">
        <p>2026 Poder Judicial de la Nación - Secretaría de Informática - Oficina de Sistemas y Tecnología (SyTec).</p>
        <p className="mt-1 font-bold text-slate-500">{APP_NAME} {APP_VERSION} · Última actualización: {APP_UPDATED_AT}</p>
        <p className="text-[10px] text-gray-300 mt-1">Persistencia PostgreSQL mediante API NestJS.</p>
      </footer>
      {helpOpen && <HelpPanel onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
