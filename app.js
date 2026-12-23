/* ==========================================
   ميزانيتي (Mizaniti) — Application Logic v1.3
   ========================================== */

(function () {
  'use strict';

  const APP_VERSION = 'v1.3';
  const STORAGE_KEY = 'mizaniti_app_state_v3';
  const SYNC_ROOM_KEY = 'mizaniti_sync_room_v3';
  const LAST_USER_KEY = 'mizaniti_last_uid_v3';

  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyBLdSm3F6FsIjutqpjiRs4XLh-wER9LNNY",
    authDomain: "mizaniti-4f2de.firebaseapp.com",
    projectId: "mizaniti-4f2de",
    storageBucket: "mizaniti-4f2de.firebasestorage.app",
    messagingSenderId: "309799419906",
    appId: "1:309799419906:web:7cc44a1662d31f2770a71b",
    measurementId: "G-BDN96P3PXJ"
  };

  let firestoreDb = null;
  let syncUnsubscribe = null;
  let isApplyingRemoteUpdate = false;
  let cloudConnected = false;

  function getSyncRoomId() {
    try {
      const saved = localStorage.getItem(SYNC_ROOM_KEY);
      if (saved && saved.trim()) return saved.trim();
    } catch (e) {}
    return 'mizaniti_v3';
  }

  function setSyncRoomId(roomId) {
    const clean = String(roomId || 'family_main').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'mizaniti_v3';
    try {
      localStorage.setItem(SYNC_ROOM_KEY, clean);
    } catch (e) {}
    return clean;
  }

  function updateCloudBadge(status, label) {
    const dot = document.getElementById('cloudSyncDot');
    const txt = document.getElementById('cloudSyncText');
    const setTxt = document.getElementById('settingsSyncStatus');
    if (dot) {
      dot.className = status === 'online'
        ? 'w-1.5 h-1.5 rounded-full bg-emerald-500'
        : status === 'error'
          ? 'w-1.5 h-1.5 rounded-full bg-rose-500'
          : 'w-1.5 h-1.5 rounded-full bg-amber-400';
    }
    if (txt) txt.textContent = label;
    if (setTxt) setTxt.textContent = label;
  }

  function extractSharedPayload() {
    return {
      currency: state.currency || 'ج.م',
      expenseAllowance: typeof state.expenseAllowance === 'number' ? state.expenseAllowance : 0,
      budgets: state.budgets || {},
      transactions: Array.isArray(state.transactions) ? state.transactions : [],
      goals: Array.isArray(state.goals) ? state.goals : [],
      users: Array.isArray(state.users) ? state.users : createDefaultUsers(),
      updatedAt: Date.now()
    };
  }

  function pushStateToCloud() {
    if (!firestoreDb || isApplyingRemoteUpdate) return;
    try {
      const roomId = getSyncRoomId();
      firestoreDb.collection('mizaniti_spaces').doc(roomId).set(extractSharedPayload(), { merge: true })
        .then(() => {
          cloudConnected = true;
          updateCloudBadge('online', 'متزامن');
        })
        .catch(() => {
          updateCloudBadge('error', 'محلي فقط');
        });
    } catch (e) {
      // Ignore cloud errors offline
    }
  }

  function forceReloadFresh(ver) {
    try {
      const base = window.location.origin + window.location.pathname;
      window.location.replace(`${base}?v=${encodeURIComponent(ver || Date.now())}&t=${Date.now()}`);
    } catch (e) {
      window.location.reload();
    }
  }

  async function checkAppUpdate(manual) {
    try {
      if (!window.location.protocol.startsWith('http')) {
        if (manual) showToast(`أنت على أحدث إصدار (${APP_VERSION})`);
        return;
      }
      const resp = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) {
        if (manual) forceReloadFresh(Date.now());
        return;
      }
      const info = await resp.json();
      if (info && info.version && info.version !== APP_VERSION) {
        showToast(`جاري التحديث إلى ${info.version}...`);
        setTimeout(() => forceReloadFresh(info.version), 450);
      } else if (manual) {
        showToast(`تطبيقك محدث بالفعل على آخر إصدار (${APP_VERSION})`);
      }
    } catch (e) {
      if (manual) forceReloadFresh(Date.now());
    }
  }

  function initCloudSync() {
    const roomInput = document.getElementById('syncRoomInput');
    if (roomInput) roomInput.value = getSyncRoomId();

    if (typeof firebase === 'undefined' || !firebase.initializeApp || !firebase.firestore) {
      updateCloudBadge('error', 'محلي فقط');
      return;
    }
    try {
      if (!firebase.apps || firebase.apps.length === 0) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }
      firestoreDb = firebase.firestore();
      subscribeToCloudRoom();
    } catch (e) {
      updateCloudBadge('error', 'محلي فقط');
    }
  }

  function subscribeToCloudRoom() {
    if (!firestoreDb) return;
    if (typeof syncUnsubscribe === 'function') {
      syncUnsubscribe();
      syncUnsubscribe = null;
    }
    const roomId = getSyncRoomId();
    updateCloudBadge('connecting', 'جاري الربط');
    try {
      const docRef = firestoreDb.collection('mizaniti_spaces').doc(roomId);
      syncUnsubscribe = docRef.onSnapshot((doc) => {
        cloudConnected = true;
        updateCloudBadge('online', 'متزامن');
        if (!doc.exists) {
          pushStateToCloud();
          return;
        }
        const data = doc.data();
        if (!data) return;
        isApplyingRemoteUpdate = true;
        try {
          if (data.currency) state.currency = data.currency;
          if (typeof data.expenseAllowance === 'number') state.expenseAllowance = data.expenseAllowance;
          if (data.budgets && typeof data.budgets === 'object') state.budgets = data.budgets;
          if (Array.isArray(data.transactions)) state.transactions = data.transactions;
          if (Array.isArray(data.goals)) state.goals = data.goals;
          if (Array.isArray(data.users) && data.users.length > 0) {
            state.users = data.users;
            if (!state.users.some(u => u.id === state.activeUserId)) {
              state.activeUserId = state.users[0].id;
            }
          }
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          } catch (e) {}
          populateLoginUserSelect();
          renderAll();
        } finally {
          isApplyingRemoteUpdate = false;
        }
      }, () => {
        updateCloudBadge('error', 'محلي فقط');
      });
    } catch (e) {
      updateCloudBadge('error', 'محلي فقط');
    }
  }

  const ARABIC_MONTHS = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];

  const EXPENSE_CATEGORIES = [
    { id: 'food', name: 'أكل ومشروبات', icon: 'utensils', color: '#f97316', bg: 'bg-orange-100 text-orange-600' },
    { id: 'transport', name: 'مواصلات', icon: 'car', color: '#3b82f6', bg: 'bg-blue-100 text-blue-600' },
    { id: 'bills', name: 'فواتير ونت', icon: 'zap', color: '#eab308', bg: 'bg-amber-100 text-amber-600' },
    { id: 'shopping', name: 'تسوق وملابس', icon: 'shopping-bag', color: '#ec4899', bg: 'bg-pink-100 text-pink-600' },
    { id: 'health', name: 'صحة وصيدلية', icon: 'heart-pulse', color: '#ef4444', bg: 'bg-rose-100 text-rose-600' },
    { id: 'fun', name: 'ترفيه وخروجات', icon: 'coffee', color: '#8b5cf6', bg: 'bg-violet-100 text-violet-600' },
    { id: 'housing', name: 'سكن وإيجار', icon: 'home', color: '#06b6d4', bg: 'bg-cyan-100 text-cyan-600' },
    { id: 'education', name: 'مصاريف الدراسة', icon: 'graduation-cap', color: '#6366f1', bg: 'bg-indigo-100 text-indigo-600' },
    { id: 'other_exp', name: 'أخرى', icon: 'package', color: '#64748b', bg: 'bg-slate-100 text-slate-600' }
  ];

  const INCOME_CATEGORIES = [
    { id: 'salary', name: 'راتب شهري', icon: 'briefcase', color: '#10b981', bg: 'bg-emerald-100 text-emerald-600' },
    { id: 'freelance', name: 'شغل إضافي', icon: 'laptop', color: '#14b8a6', bg: 'bg-teal-100 text-teal-600' },
    { id: 'gift', name: 'مكافأة / هدية', icon: 'gift', color: '#22c55e', bg: 'bg-green-100 text-green-600' },
    { id: 'other_inc', name: 'دخل آخر', icon: 'coins', color: '#0ea5e9', bg: 'bg-sky-100 text-sky-600' }
  ];

  const ALL_CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];

  const ROLE_META = {
    admin: { label: 'مدير', badge: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    editor: { label: 'شريك', badge: 'bg-indigo-100 text-indigo-700 border-indigo-200' },
    viewer: { label: 'مشاهد', badge: 'bg-slate-200 text-slate-700 border-slate-300' }
  };

  const PERMISSION_DEFS = [
    { key: 'expensesOnly', label: 'إظهار المصاريف فقط (إخفاء الدخل)' },
    { key: 'canAddTx', label: 'إضافة مصاريف' },
    { key: 'canEditTx', label: 'تعديل المصاريف' },
    { key: 'canDeleteTx', label: 'حذف المصاريف' },
    { key: 'canManageBudgets', label: 'تعديل الميزانية' },
    { key: 'canManageGoals', label: 'إدارة الأهداف' },
    { key: 'canViewReports', label: 'التقارير والتصدير' },
    { key: 'canManageUsers', label: 'إدارة الصلاحيات' }
  ];

  function getDefaultPermsForRole(role) {
    if (role === 'admin') {
      return { expensesOnly: false, canAddTx: true, canEditTx: true, canDeleteTx: true, canManageBudgets: true, canManageGoals: true, canViewReports: true, canManageUsers: true };
    }
    if (role === 'editor') {
      return { expensesOnly: true, canAddTx: true, canEditTx: true, canDeleteTx: false, canManageBudgets: false, canManageGoals: true, canViewReports: true, canManageUsers: false };
    }
    return { expensesOnly: true, canAddTx: false, canEditTx: false, canDeleteTx: false, canManageBudgets: false, canManageGoals: false, canViewReports: true, canManageUsers: false };
  }

  function createDefaultUsers() {
    return [
      { id: 'u_admin', name: 'هيثم فتحي', role: 'admin', pin: '1234', permissions: getDefaultPermsForRole('admin') },
      { id: 'u_partner', name: 'الشريك', role: 'editor', pin: '0000', permissions: getDefaultPermsForRole('editor') }
    ];
  }

  function getCategoryById(id) {
    return ALL_CATEGORIES.find(c => c.id === id) || EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];
  }

  function createDemoState() {
    const now = new Date();
    return {
      currency: 'ج.م',
      expenseAllowance: 0,
      biometric: { enabled: false, credentialId: '', fallbackPin: '1234' },
      activeUserId: 'u_admin',
      users: createDefaultUsers(),
      currentYear: now.getFullYear(),
      currentMonth: now.getMonth(),
      budgets: {
        food: 0,
        transport: 0,
        bills: 0,
        shopping: 0,
        health: 0,
        fun: 0,
        housing: 0,
        education: 0,
        other_exp: 0
      },
      transactions: [],
      goals: []
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.transactions)) {
          if (parsed.budgets && parsed.budgets.education === undefined) {
            parsed.budgets.education = 1500;
          }
          if (typeof parsed.expenseAllowance !== 'number' || Number.isNaN(parsed.expenseAllowance)) {
            parsed.expenseAllowance = 10000;
          }
          if (!parsed.biometric || typeof parsed.biometric !== 'object') {
            parsed.biometric = { enabled: false, credentialId: '', fallbackPin: '1234' };
          }
          if (!Array.isArray(parsed.users) || parsed.users.length === 0) {
            parsed.users = createDefaultUsers();
            parsed.activeUserId = parsed.users[0].id;
          }
          if (!parsed.activeUserId || !parsed.users.some(u => u.id === parsed.activeUserId)) {
            parsed.activeUserId = parsed.users[0].id;
          }
          parsed.users.forEach(u => {
            if (!u.permissions) u.permissions = getDefaultPermsForRole(u.role);
            if (u.permissions.expensesOnly === undefined) {
              u.permissions.expensesOnly = u.role !== 'admin';
            }
          });
          return parsed;
        }
      }
    } catch (e) {
      // Ignore storage errors in restricted environments
    }
    return createDemoState();
  }

  function saveState(skipCloud) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // Ignore storage errors
    }
    if (!skipCloud) {
      pushStateToCloud();
    }
  }

  let state = loadState();
  let activeTab = 'home';
  let txFilterType = 'all';
  let txFilterCategory = 'all';
  let txSearchQuery = '';
  let modalTxType = 'expense';
  let modalSelectedCategory = 'food';
  let expenseChartInstance = null;
  let pendingConfirmCallback = null;
  let toastTimer = null;
  let hideAdminAmounts = true;
  let pendingPinUserId = null;

  function getActiveUser() {
    if (!Array.isArray(state.users) || state.users.length === 0) {
      state.users = createDefaultUsers();
      state.activeUserId = state.users[0].id;
    }
    return state.users.find(u => u.id === state.activeUserId) || state.users[0];
  }

  function hasPerm(permKey) {
    const u = getActiveUser();
    return Boolean(u && u.permissions && u.permissions[permKey]);
  }

  function isExpensesOnly() {
    return hasPerm('expensesOnly');
  }

  function requirePerm(permKey, customMsg) {
    if (hasPerm(permKey)) return true;
    showToast(customMsg || 'ليس لديك صلاحية لتنفيذ هذا الإجراء');
    return false;
  }

  function formatMoney(val) {
    const num = Number(val) || 0;
    return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  function getMonthKey(year, monthIndex) {
    const m = String(monthIndex + 1).padStart(2, '0');
    return `${year}-${m}`;
  }

  function getCurrentTimeHHMM() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }

  function formatArabicTime(timeStr) {
    if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return '';
    const parts = timeStr.split(':');
    let h = parseInt(parts[0], 10);
    const m = parts[1] || '00';
    if (Number.isNaN(h)) return '';
    const period = h >= 12 ? 'م' : 'ص';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, '0')}:${m} ${period}`;
  }

  function getMonthTransactions() {
    const prefix = getMonthKey(state.currentYear, state.currentMonth);
    const onlyExp = isExpensesOnly();
    return state.transactions
      .filter(t => typeof t.date === 'string' && t.date.startsWith(prefix) && (!onlyExp || t.type === 'expense'))
      .sort((a, b) => {
        const keyA = `${a.date || ''} ${a.time || '00:00'}`;
        const keyB = `${b.date || ''} ${b.time || '00:00'}`;
        return keyB.localeCompare(keyA) || b.id.localeCompare(a.id);
      });
  }

  function showToast(msg) {
    const toast = document.getElementById('toast');
    const text = document.getElementById('toastText');
    text.textContent = msg;
    toast.classList.remove('opacity-0', '-translate-y-2');
    toast.classList.add('opacity-100', 'translate-y-0');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('opacity-100', 'translate-y-0');
      toast.classList.add('opacity-0', '-translate-y-2');
    }, 2300);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  }

  function askConfirm(title, message, onConfirm) {
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    pendingConfirmCallback = onConfirm;
    openModal('confirmModal');
  }

  function updateCurrencySymbols() {
    document.querySelectorAll('.currency-symbol').forEach(el => {
      el.textContent = state.currency;
    });
    document.querySelectorAll('.curr-btn').forEach(btn => {
      const isSelected = btn.dataset.currency === state.currency;
      btn.className = isSelected
        ? 'curr-btn py-2 rounded-xl border text-xs font-bold transition bg-emerald-600 text-white border-emerald-600'
        : 'curr-btn py-2 rounded-xl border text-xs font-bold transition bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100';
    });
  }

  function renderTransactionCard(tx) {
    const cat = getCategoryById(tx.category);
    const isExp = tx.type === 'expense';
    const sign = isExp ? '-' : '+';
    const amtColor = isExp ? 'text-rose-600' : 'text-emerald-600';
    const noteText = tx.note && tx.note.trim() ? tx.note.trim() : cat.name;

    return `
      <div class="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center justify-between gap-3 shadow-sm hover:border-slate-300 transition">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-xl ${cat.bg} flex items-center justify-center shrink-0">
            <i data-lucide="${cat.icon}" class="w-5 h-5"></i>
          </div>
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-800 truncate">${escapeHtml(noteText)}</p>
            <div class="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 mt-0.5">
              <span>${escapeHtml(cat.name)}</span>
              <span>•</span>
              <span class="num-font">${escapeHtml(tx.date)}</span>
              ${tx.time ? `<span>•</span><span class="inline-flex items-center gap-0.5 text-slate-500"><i data-lucide="clock" class="w-3 h-3"></i><span class="num-font">${escapeHtml(formatArabicTime(tx.time))}</span></span>` : ''}
              ${tx.addedBy ? `<span>•</span><span class="text-slate-400">${escapeHtml(tx.addedBy)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <div class="text-left">
            <span class="text-sm font-extrabold num-font ${amtColor}">${sign}${formatMoney(tx.amount)}</span>
            <span class="text-[10px] font-semibold text-slate-400 mr-0.5">${escapeHtml(state.currency)}</span>
          </div>
          ${hasPerm('canEditTx') ? `<button type="button" data-edit-tx="${tx.id}" aria-label="تعديل" class="w-7 h-7 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-500 flex items-center justify-center transition">
            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
          </button>` : ''}
          ${hasPerm('canDeleteTx') ? `<button type="button" data-delete-tx="${tx.id}" aria-label="حذف" class="w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-500 flex items-center justify-center transition">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>` : ''}
        </div>
      </div>
    `;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderHome() {
    const monthTxs = getMonthTransactions();
    const totalIncome = monthTxs.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
    const totalExpense = monthTxs.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
    const balance = totalIncome - totalExpense;

    const onlyExp = isExpensesOnly();
    const allowance = Math.max(0, Number(state.expenseAllowance || 0));
    const allowanceRemaining = allowance - totalExpense;
    const usagePct = allowance > 0 ? Math.min(100, Math.round((totalExpense / allowance) * 100)) : (totalExpense > 0 ? 100 : 0);

    document.getElementById('heroIncomeExpenseGrid').classList.remove('hidden');
    document.getElementById('heroSpendRatioWrap').classList.remove('hidden');
    document.getElementById('expenseUsageCard').classList.toggle('hidden', onlyExp);

    if (onlyExp) {
      const eyeBtn = document.getElementById('toggleBalanceVisBtn');
      if (eyeBtn) eyeBtn.classList.add('hidden');
      document.getElementById('heroMainLabel').textContent = 'المتبقي من رصيد الاستخدام';
      document.getElementById('heroBalance').textContent = formatMoney(allowanceRemaining);
      document.getElementById('heroLeftBoxLabel').textContent = 'رصيد الاستخدام';
      document.getElementById('heroIncome').textContent = formatMoney(allowance);
      document.getElementById('heroExpense').textContent = formatMoney(totalExpense);
      document.getElementById('spendRatioTitle').textContent = 'نسبة استخدام رصيد المصاريف';
      document.getElementById('savingsBadge').textContent = allowanceRemaining >= 0 ? 'وضع المصاريف فقط' : 'تجاوز رصيد الاستخدام';
      document.getElementById('savingsBadge').className = allowanceRemaining >= 0
        ? 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/20'
        : 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/25 text-rose-200 border border-rose-400/30';

      document.getElementById('spendRatioLabel').textContent = `${usagePct}%`;
      const bar = document.getElementById('spendRatioBar');
      bar.style.width = `${usagePct}%`;
      bar.className = usagePct >= 90
        ? 'h-full bg-rose-400 rounded-full transition-all duration-300'
        : usagePct >= 75
          ? 'h-full bg-amber-400 rounded-full transition-all duration-300'
          : 'h-full bg-emerald-400 rounded-full transition-all duration-300';
    } else {
      const eyeBtn = document.getElementById('toggleBalanceVisBtn');
      if (eyeBtn) {
        eyeBtn.classList.remove('hidden');
        eyeBtn.innerHTML = `<i data-lucide="${hideAdminAmounts ? 'eye' : 'eye-off'}" class="w-4 h-4"></i>`;
      }
      document.getElementById('heroMainLabel').textContent = 'الرصيد المتاح هذا الشهر';
      document.getElementById('heroBalance').textContent = hideAdminAmounts ? '••••••' : formatMoney(balance);
      document.getElementById('heroLeftBoxLabel').textContent = 'الدخل';
      document.getElementById('heroIncome').textContent = hideAdminAmounts ? '••••' : formatMoney(totalIncome);
      document.getElementById('heroExpense').textContent = hideAdminAmounts ? '••••' : formatMoney(totalExpense);
      document.getElementById('spendRatioTitle').textContent = 'نسبة الإنفاق من الدخل';

      const spendPct = totalIncome > 0 ? Math.min(100, Math.round((totalExpense / totalIncome) * 100)) : (totalExpense > 0 ? 100 : 0);
      const savingsPct = totalIncome > 0 ? Math.max(0, Math.round(((totalIncome - totalExpense) / totalIncome) * 100)) : 0;

      document.getElementById('savingsBadge').textContent = balance >= 0 ? `ادخار ${savingsPct}%` : 'تجاوز الدخل';
      document.getElementById('savingsBadge').className = balance >= 0
        ? 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/20'
        : 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/25 text-rose-200 border border-rose-400/30';

      document.getElementById('spendRatioLabel').textContent = `${spendPct}%`;
      const bar = document.getElementById('spendRatioBar');
      bar.style.width = `${spendPct}%`;
      bar.className = spendPct >= 90
        ? 'h-full bg-rose-400 rounded-full transition-all duration-300'
        : spendPct >= 70
          ? 'h-full bg-amber-400 rounded-full transition-all duration-300'
          : 'h-full bg-emerald-400 rounded-full transition-all duration-300';

      // Update Expense Usage Balance Card
      document.getElementById('usageSpentVal').textContent = formatMoney(totalExpense);
      document.getElementById('usageLimitVal').textContent = formatMoney(allowance);
      const subEl = document.getElementById('usageRemainingSub');
      if (allowanceRemaining >= 0) {
        subEl.textContent = `متبقي ${formatMoney(allowanceRemaining)} ${state.currency} (${usagePct}% مستخدم)`;
        subEl.className = 'text-[11px] font-semibold text-emerald-700';
      } else {
        subEl.textContent = `تجاوز الرصيد بـ ${formatMoney(Math.abs(allowanceRemaining))} ${state.currency}`;
        subEl.className = 'text-[11px] font-bold text-rose-600';
      }
      const uBar = document.getElementById('usageProgressBar');
      uBar.style.width = `${usagePct}%`;
      uBar.className = usagePct >= 90
        ? 'h-full bg-rose-500 rounded-full transition-all duration-300'
        : usagePct >= 75
          ? 'h-full bg-amber-500 rounded-full transition-all duration-300'
          : 'h-full bg-emerald-500 rounded-full transition-all duration-300';
    }

    // Check category budget alerts
    const spentByCat = {};
    monthTxs.filter(t => t.type === 'expense').forEach(t => {
      spentByCat[t.category] = (spentByCat[t.category] || 0) + Number(t.amount || 0);
    });
    const overCats = EXPENSE_CATEGORIES.filter(c => {
      const lim = Number(state.budgets[c.id] || 0);
      return lim > 0 && (spentByCat[c.id] || 0) >= lim * 0.85;
    });

    const alertBox = document.getElementById('budgetAlertBox');
    if (overCats.length > 0) {
      const names = overCats.map(c => c.name).join('، ');
      document.getElementById('budgetAlertText').textContent = `تنبيه ميزانية: اقتربت من الحد الشهري أو تجاوزته في (${names}).`;
      alertBox.classList.remove('hidden');
    } else {
      alertBox.classList.add('hidden');
    }

    const recentContainer = document.getElementById('recentTxList');
    const recent = monthTxs.slice(0, 5);
    if (recent.length === 0) {
      recentContainer.innerHTML = `
        <div class="bg-white rounded-2xl border border-dashed border-slate-300 p-6 text-center space-y-1.5">
          <p class="text-sm font-bold text-slate-600">مفيش معاملات في الشهر ده</p>
          <p class="text-xs text-slate-400">اضغط على زر + تحت لتسجيل أول مصروف أو دخل</p>
        </div>
      `;
    } else {
      recentContainer.innerHTML = recent.map(renderTransactionCard).join('');
    }
  }

  function renderTransactions() {
    const monthTxs = getMonthTransactions();
    const q = txSearchQuery.trim().toLowerCase();

    const filtered = monthTxs.filter(t => {
      if (txFilterType !== 'all' && t.type !== txFilterType) return false;
      if (txFilterCategory !== 'all' && t.category !== txFilterCategory) return false;
      if (q) {
        const cat = getCategoryById(t.category);
        const hay = `${t.note || ''} ${cat.name} ${t.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const net = filtered.reduce((sum, t) => sum + (t.type === 'income' ? Number(t.amount || 0) : -Number(t.amount || 0)), 0);
    document.getElementById('filteredCountLabel').textContent = `${filtered.length} معاملة`;
    const netEl = document.getElementById('filteredNetLabel');
    netEl.textContent = `${net >= 0 ? '+' : ''}${formatMoney(net)} ${state.currency}`;
    netEl.className = `font-extrabold num-font ${net >= 0 ? 'text-emerald-700' : 'text-rose-600'}`;

    const listEl = document.getElementById('allTxList');
    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center">
          <p class="text-sm font-bold text-slate-600">لا توجد نتائج مطابقة</p>
          <p class="text-xs text-slate-400 mt-1">جرب تغيير الفلتر أو إضافة معاملة جديدة</p>
        </div>
      `;
    } else {
      listEl.innerHTML = filtered.map(renderTransactionCard).join('');
    }
  }

  function renderBudgets() {
    const monthTxs = getMonthTransactions().filter(t => t.type === 'expense');
    const spentByCat = {};
    let totalExp = 0;
    monthTxs.forEach(t => {
      const a = Number(t.amount || 0);
      spentByCat[t.category] = (spentByCat[t.category] || 0) + a;
      totalExp += a;
    });

    document.getElementById('chartTotalExpense').textContent = `${formatMoney(totalExp)} ${state.currency}`;

    // Render Donut Chart
    const chartDataCats = EXPENSE_CATEGORIES.filter(c => (spentByCat[c.id] || 0) > 0);
    const emptyEl = document.getElementById('chartEmptyState');
    const canvas = document.getElementById('expenseChart');

    if (expenseChartInstance) {
      expenseChartInstance.destroy();
      expenseChartInstance = null;
    }

    if (chartDataCats.length === 0) {
      emptyEl.classList.remove('hidden');
    } else {
      emptyEl.classList.add('hidden');
      if (typeof Chart !== 'undefined') {
        expenseChartInstance = new Chart(canvas.getContext('2d'), {
          type: 'doughnut',
          data: {
            labels: chartDataCats.map(c => c.name),
            datasets: [{
              data: chartDataCats.map(c => spentByCat[c.id]),
              backgroundColor: chartDataCats.map(c => c.color),
              borderWidth: 2,
              borderColor: '#ffffff'
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '66%',
            plugins: {
              legend: {
                position: 'bottom',
                rtl: true,
                labels: {
                  font: { family: 'Cairo', size: 11, weight: 'bold' },
                  boxWidth: 10,
                  padding: 12
                }
              }
            }
          }
        });
      }
    }

    // Render Category Budget Rows
    const listEl = document.getElementById('budgetCategoryList');
    listEl.innerHTML = EXPENSE_CATEGORIES.map(cat => {
      const spent = spentByCat[cat.id] || 0;
      const limit = Number(state.budgets[cat.id] || 0);
      const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
      const isOver = limit > 0 && spent > limit;
      const barColor = isOver ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500';

      return `
        <button type="button" data-edit-budget="${cat.id}" class="w-full text-right bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-sm hover:border-emerald-300 transition block">
          <div class="flex items-center justify-between mb-2">
            <div class="flex items-center gap-2.5">
              <div class="w-9 h-9 rounded-xl ${cat.bg} flex items-center justify-center">
                <i data-lucide="${cat.icon}" class="w-4 h-4"></i>
              </div>
              <div>
                <div class="text-sm font-bold text-slate-800">${escapeHtml(cat.name)}</div>
                <div class="text-[11px] ${isOver ? 'text-rose-600 font-bold' : 'text-slate-500'}">
                  ${isOver ? `تجاوز الحد بـ ${formatMoney(spent - limit)} ${escapeHtml(state.currency)}` : limit > 0 ? `متبقي ${formatMoney(Math.max(0, limit - spent))} ${escapeHtml(state.currency)}` : 'بدون حد شهري'}
                </div>
              </div>
            </div>
            <div class="text-left">
              <div class="text-xs font-extrabold num-font text-slate-800">${formatMoney(spent)} <span class="text-slate-400 font-semibold">/ ${formatMoney(limit)}</span></div>
              ${hasPerm('canManageBudgets') ? '<div class="text-[10px] font-bold text-emerald-600 mt-0.5">تعديل الحد</div>' : '<div class="text-[10px] font-semibold text-slate-400 mt-0.5">عرض فقط</div>'}
            </div>
          </div>
          <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div class="h-full ${barColor} rounded-full transition-all duration-300" style="width: ${pct}%"></div>
          </div>
        </button>
      `;
    }).join('');
  }

  function renderGoals() {
    const totalSaved = state.goals.reduce((s, g) => s + Number(g.saved || 0), 0);
    document.getElementById('totalGoalsSaved').textContent = formatMoney(totalSaved);

    const listEl = document.getElementById('goalsList');
    if (state.goals.length === 0) {
      listEl.innerHTML = `
        <div class="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
          <p class="text-sm font-bold text-slate-600">لسه مفيش أهداف ادخار</p>
          <p class="text-xs text-slate-400">اضغط "هدف جديد" وابدأ التحويش لخططك</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = state.goals.map(g => {
      const target = Math.max(1, Number(g.target || 1));
      const saved = Number(g.saved || 0);
      const pct = Math.min(100, Math.round((saved / target) * 100));
      const remaining = Math.max(0, target - saved);
      const done = saved >= target;

      return `
        <div class="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="flex items-center gap-2">
                <h3 class="text-sm font-extrabold text-slate-900">${escapeHtml(g.name)}</h3>
                ${done ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">مكتمل 🎉</span>' : ''}
              </div>
              <p class="text-xs text-slate-500 mt-0.5">
                ${done ? 'حققت هدفك بالكامل!' : `متبقي ${formatMoney(remaining)} ${escapeHtml(state.currency)}`}
              </p>
            </div>
            ${hasPerm('canManageGoals') ? `<button type="button" data-delete-goal="${g.id}" aria-label="حذف الهدف" class="w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-500 flex items-center justify-center transition">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>` : ''}
          </div>

          <div>
            <div class="flex items-center justify-between text-xs mb-1.5">
              <span class="font-extrabold num-font text-emerald-700">${formatMoney(saved)} ${escapeHtml(state.currency)}</span>
              <span class="font-bold num-font text-slate-500">${pct}% من ${formatMoney(target)}</span>
            </div>
            <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div class="h-full bg-gradient-to-l from-emerald-500 to-teal-500 rounded-full transition-all duration-300" style="width: ${pct}%"></div>
            </div>
          </div>

          ${hasPerm('canManageGoals') ? `<button type="button" data-deposit-goal="${g.id}" class="w-full py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-extrabold flex items-center justify-center gap-1.5 transition">
            <i data-lucide="plus" class="w-3.5 h-3.5"></i>
            إضافة مبلغ للهدف
          </button>` : ''}
        </div>
      `;
    }).join('');
  }

  function populateCategoryFilter() {
    const sel = document.getElementById('txCategoryFilter');
    if (!sel) return;
    const current = sel.value || 'all';
    const cats = isExpensesOnly() ? EXPENSE_CATEGORIES : ALL_CATEGORIES;
    sel.innerHTML = '<option value="all">كل الفئات</option>' +
      cats.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
    sel.value = cats.some(c => c.id === current) ? current : 'all';
  }

  function renderCategoryPicker() {
    const list = modalTxType === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
    if (!list.some(c => c.id === modalSelectedCategory)) {
      modalSelectedCategory = list[0].id;
    }
    const grid = document.getElementById('categoryPickerGrid');
    grid.innerHTML = list.map(cat => {
      const active = cat.id === modalSelectedCategory;
      return `
        <button type="button" data-pick-cat="${cat.id}" class="flex flex-col items-center gap-1 p-2 rounded-2xl border transition ${active ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/20' : 'border-slate-200 bg-white hover:bg-slate-50'}">
          <span class="w-8 h-8 rounded-xl ${cat.bg} flex items-center justify-center">
            <i data-lucide="${cat.icon}" class="w-4 h-4"></i>
          </span>
          <span class="text-[10px] font-bold text-slate-700 text-center leading-tight">${escapeHtml(cat.name)}</span>
        </button>
      `;
    }).join('');
    refreshIcons();
  }

  function setModalTxType(type) {
    modalTxType = type;
    const expBtn = document.getElementById('typeExpenseBtn');
    const incBtn = document.getElementById('typeIncomeBtn');
    if (type === 'expense') {
      expBtn.className = 'py-2 rounded-xl text-xs font-extrabold transition bg-rose-500 text-white shadow-sm';
      incBtn.className = 'py-2 rounded-xl text-xs font-extrabold transition text-slate-600';
    } else {
      incBtn.className = 'py-2 rounded-xl text-xs font-extrabold transition bg-emerald-600 text-white shadow-sm';
      expBtn.className = 'py-2 rounded-xl text-xs font-extrabold transition text-slate-600';
    }
    renderCategoryPicker();
  }

  function openTxModal(defaultType, editTx) {
    if (editTx) {
      if (!requirePerm('canEditTx', 'ليس لديك صلاحية تعديل المعاملات')) return;
    } else {
      if (!requirePerm('canAddTx', 'ليس لديك صلاحية إضافة معاملات جديدة')) return;
    }
    document.getElementById('txEditId').value = editTx ? editTx.id : '';
    document.getElementById('txModalTitle').textContent = editTx ? 'تعديل المعاملة' : 'إضافة معاملة جديدة';
    document.getElementById('txAmountInput').value = editTx ? editTx.amount : '';
    document.getElementById('txNoteInput').value = editTx ? (editTx.note || '') : '';

    const today = new Date();
    const defaultDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    document.getElementById('txDateInput').value = editTx ? editTx.date : defaultDate;
    document.getElementById('txTimeInput').value = editTx ? (editTx.time || getCurrentTimeHHMM()) : getCurrentTimeHHMM();

    const onlyExp = isExpensesOnly();
    const typeSwitchWrap = document.getElementById('txTypeSwitchWrap');
    if (typeSwitchWrap) typeSwitchWrap.classList.toggle('hidden', onlyExp);
    const resolvedType = onlyExp ? 'expense' : (editTx ? editTx.type : (defaultType || 'expense'));
    modalSelectedCategory = editTx ? editTx.category : (resolvedType === 'income' ? 'salary' : 'food');
    setModalTxType(resolvedType);
    openModal('txModal');
  }

  function switchTab(tab) {
    activeTab = tab;
    ['home', 'transactions', 'budgets', 'goals'].forEach(t => {
      const sec = document.getElementById(`view-${t}`);
      if (sec) sec.classList.toggle('hidden', t !== tab);
    });
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function applyPermissionsUI() {
    const user = getActiveUser();
    const roleInfo = ROLE_META[user.role] || ROLE_META.viewer;
    const badgeEl = document.getElementById('activeUserBadgeText');
    if (badgeEl) badgeEl.textContent = `${user.name} • ${roleInfo.label}`;

    const canAdd = hasPerm('canAddTx');
    const canGoals = hasPerm('canManageGoals');
    const canReports = hasPerm('canViewReports');
    const canUsers = hasPerm('canManageUsers');

    const toggleDim = (id, allowed) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('opacity-45', !allowed);
    };

    toggleDim('fabAddBtn', canAdd);
    toggleDim('quickExpenseBtn', canAdd);
    toggleDim('quickIncomeBtn', canAdd);
    toggleDim('quickGoalBtn', canGoals);
    toggleDim('addGoalTopBtn', canGoals);
    toggleDim('quickReportBtn', canReports);
    toggleDim('openReportBtn', canReports);
    toggleDim('exportCsvBtn', canReports);
    toggleDim('openPermissionsBtn', canUsers);
    toggleDim('switchToManagePermsBtn', canUsers);
    toggleDim('restoreDemoBtn', canUsers);
    toggleDim('clearAllDataBtn', canUsers);

    const onlyExp = isExpensesOnly();
    const incQuickBtn = document.getElementById('quickIncomeBtn');
    if (incQuickBtn) incQuickBtn.classList.toggle('hidden', onlyExp);
    const incFilterPill = document.querySelector('[data-filter-type="income"]');
    if (incFilterPill) incFilterPill.classList.toggle('hidden', onlyExp);
    if (onlyExp && txFilterType === 'income') txFilterType = 'all';
    populateCategoryFilter();
    updateFingerprintUI();
  }

  function updateFingerprintUI() {
    const enabled = Boolean(state.biometric && state.biometric.enabled);
    const hasRealCred = Boolean(state.biometric && state.biometric.credentialId);
    const statusEl = document.getElementById('fpStatusText');
    const toggleBtn = document.getElementById('toggleFingerprintBtn');
    const quickLock = document.getElementById('quickLockBtn');
    if (statusEl) {
      if (enabled && hasRealCred) {
        statusEl.textContent = 'مفعّل — مربوط ببصمة الجهاز الحقيقية';
        statusEl.className = 'text-[11px] font-bold text-emerald-700';
      } else if (enabled) {
        statusEl.textContent = 'مفعّل — محمي برمز PIN (الجهاز لا يدعم البصمة)';
        statusEl.className = 'text-[11px] font-bold text-amber-700';
      } else {
        statusEl.textContent = 'غير مفعّل';
        statusEl.className = 'text-[11px] font-semibold text-slate-500';
      }
    }
    if (toggleBtn) {
      toggleBtn.textContent = enabled ? 'إيقاف' : 'تفعيل';
      toggleBtn.className = enabled
        ? 'px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition'
        : 'px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition';
    }
    if (quickLock) {
      quickLock.className = enabled
        ? 'w-9 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm flex items-center justify-center transition'
        : 'w-9 h-9 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 flex items-center justify-center transition';
    }
  }

  function getLastUserId() {
    try {
      return localStorage.getItem(LAST_USER_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function setLastUserId(uid) {
    try {
      if (uid) localStorage.setItem(LAST_USER_KEY, uid);
      else localStorage.removeItem(LAST_USER_KEY);
    } catch (e) {}
  }

  function populateLoginUserSelect() {
    const sel = document.getElementById('loginUserSelect');
    if (!sel) return;
    const prev = sel.value || getLastUserId();
    sel.innerHTML = state.users.map(u => {
      const r = ROLE_META[u.role] || ROLE_META.viewer;
      return `<option value="${u.id}">${escapeHtml(u.name)} (${r.label})</option>`;
    }).join('');
    if (prev && state.users.some(u => u.id === prev)) sel.value = prev;
  }

  function showLoginScreen() {
    populateLoginUserSelect();
    document.getElementById('loginPinInput').value = '';
    document.getElementById('loginErrorMsg').classList.add('hidden');
    const fpLoginBtn = document.getElementById('loginFingerprintBtn');
    if (fpLoginBtn) {
      const hasCred = Boolean(state.biometric && state.biometric.enabled && state.biometric.credentialId);
      fpLoginBtn.classList.toggle('hidden', !hasCred);
    }
    document.getElementById('loginScreen').classList.remove('hidden');
    refreshIcons();
  }

  function hideLoginScreen() {
    document.getElementById('loginScreen').classList.add('hidden');
  }

  function openFingerprintLockScreen(autoPrompt) {
    const user = getActiveUser();
    const roleInfo = ROLE_META[user.role] || ROLE_META.viewer;
    const hasRealCred = Boolean(state.biometric && state.biometric.credentialId);
    document.getElementById('lockScreenUserLabel').textContent = `${user.name} • ${roleInfo.label}`;
    document.getElementById('fpScanHint').textContent = hasRealCred
      ? 'اضغط على أيقونة البصمة لاستدعاء مستشعر تليفونك'
      : 'لم يتم ربط بصمة حقيقية على هذا الجهاز — استخدم رمز PIN';
    document.getElementById('fpModeNote').textContent = hasRealCred
      ? 'مربوط ببصمة الجهاز الحقيقية (WebAuthn)'
      : 'افتح من موبايل يدعم البصمة وفعّلها من الإعدادات، أو ادخل بـ PIN';
    document.getElementById('lockPinFallbackBox').classList.toggle('hidden', hasRealCred);
    document.getElementById('lockPinInput').value = '';
    document.getElementById('fingerprintLockScreen').classList.remove('hidden');
    refreshIcons();
    if (autoPrompt && hasRealCred) {
      setTimeout(() => { verifyBiometricAndUnlock(false); }, 150);
    }
  }

  function unlockAppSuccess(msg) {
    document.getElementById('fingerprintLockScreen').classList.add('hidden');
    showToast(msg || 'تم التحقق وفتح التطبيق');
  }

  async function registerRealBiometricIfSupported() {
    try {
      if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials || !navigator.credentials.create) {
        return { ok: false, reason: 'افتح التطبيق من متصفح Chrome أو Safari عبر رابط HTTPS لتشغيل البصمة' };
      }
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const userId = new Uint8Array(16);
      crypto.getRandomValues(userId);
      const cred = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: 'ميزانيتي' },
          user: { id: userId, name: getActiveUser().id, displayName: getActiveUser().name },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required'
          },
          timeout: 60000
        }
      });
      if (cred && cred.rawId) {
        state.biometric.credentialId = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
        return { ok: true };
      }
      return { ok: false, reason: 'لم يكتمل تسجيل البصمة' };
    } catch (e) {
      if (e && e.name === 'NotAllowedError') {
        return { ok: false, reason: 'تم إلغاء نافذة البصمة — جرب الضغط مرة أخرى' };
      }
      return { ok: false, reason: 'تأكد من فتح الرابط في Chrome مباشرة وتفعيل قفل البصمة في إعدادات التليفون' };
    }
  }

  async function verifyBiometricAndUnlock(fromLogin) {
    const hint = document.getElementById('fpScanHint');
    if (!state.biometric || !state.biometric.credentialId) {
      if (hint) hint.textContent = 'لا توجد بصمة مسجلة على هذا الجهاز — استخدم رمز PIN بالأسفل';
      document.getElementById('lockPinFallbackBox').classList.remove('hidden');
      return false;
    }
    if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials || !navigator.credentials.get) {
      if (hint) hint.textContent = 'مستشعر البصمة غير متاح هنا — استخدم رمز PIN بالأسفل';
      document.getElementById('lockPinFallbackBox').classList.remove('hidden');
      return false;
    }

    if (hint) hint.textContent = 'ضع إصبعك على مستشعر البصمة في تليفونك...';
    try {
      const rawStr = atob(state.biometric.credentialId);
      const rawId = new Uint8Array(rawStr.length);
      for (let i = 0; i < rawStr.length; i++) rawId[i] = rawStr.charCodeAt(i);
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{ id: rawId, type: 'public-key' }],
          userVerification: 'required',
          timeout: 60000
        }
      });
      if (assertion) {
        if (fromLogin) {
          const uid = document.getElementById('loginUserSelect').value;
          const u = state.users.find(x => x.id === uid) || state.users[0];
          if (u) {
            state.activeUserId = u.id;
            setLastUserId(u.id);
            saveState(true);
          }
          hideLoginScreen();
          renderAll();
          showToast('تم الدخول ببصمة التليفون');
        } else {
          unlockAppSuccess('تم التحقق ببصمة التليفون الحقيقية');
        }
        return true;
      }
      if (hint) hint.textContent = 'فشل التحقق — حاول مرة أخرى';
      return false;
    } catch (e) {
      if (hint) hint.textContent = 'لم يتم التحقق من البصمة — اضغط للمحاولة مرة أخرى أو استخدم PIN';
      if (fromLogin) showToast('لم يتم التحقق من البصمة — جرب رمز PIN');
      return false;
    }
  }

  function renderUserSwitchList() {
    const active = getActiveUser();
    const container = document.getElementById('userSwitchList');
    document.getElementById('pinPromptBox').classList.add('hidden');
    pendingPinUserId = null;

    container.innerHTML = state.users.map(u => {
      const isCurrent = u.id === active.id;
      const r = ROLE_META[u.role] || ROLE_META.viewer;
      const enabledCount = PERMISSION_DEFS.filter(p => u.permissions && u.permissions[p.key]).length;
      return `
        <button type="button" data-select-user="${u.id}" class="w-full text-right p-3 rounded-2xl border transition flex items-center justify-between ${isCurrent ? 'border-emerald-500 bg-emerald-50/70' : 'border-slate-200 bg-white hover:bg-slate-50'}">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl ${isCurrent ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'} font-extrabold text-sm flex items-center justify-center">
              ${escapeHtml(u.name.charAt(0))}
            </div>
            <div>
              <div class="flex items-center gap-1.5">
                <span class="text-sm font-extrabold text-slate-900">${escapeHtml(u.name)}</span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${r.badge}">${r.label}</span>
                ${u.pin ? '<i data-lucide="lock" class="w-3 h-3 text-slate-400"></i>' : ''}
              </div>
              <p class="text-[11px] text-slate-500 mt-0.5">${enabledCount} من ${PERMISSION_DEFS.length} صلاحيات مفعلة</p>
            </div>
          </div>
          ${isCurrent ? '<span class="text-[11px] font-extrabold text-emerald-700">نشط الآن</span>' : '<span class="text-[11px] font-bold text-slate-400">تبديل</span>'}
        </button>
      `;
    }).join('');
    refreshIcons();
  }

  function renderPermissionsUsersList() {
    const active = getActiveUser();
    const container = document.getElementById('permissionsUsersList');
    container.innerHTML = state.users.map(u => {
      const r = ROLE_META[u.role] || ROLE_META.viewer;
      const isSelf = u.id === active.id;
      return `
        <div class="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <div class="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 font-extrabold text-xs flex items-center justify-center">${escapeHtml(u.name.charAt(0))}</div>
              <div>
                <div class="flex items-center gap-1.5">
                  <span class="text-sm font-extrabold text-slate-900">${escapeHtml(u.name)}</span>
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${r.badge}">${r.label}</span>
                  ${isSelf ? '<span class="text-[10px] font-bold text-emerald-600">(أنت)</span>' : ''}
                </div>
              </div>
            </div>
            <div class="flex items-center gap-1.5">
              <select data-user-role="${u.id}" ${isSelf ? 'disabled' : ''} class="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-700 disabled:opacity-50">
                <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>مدير</option>
                <option value="editor" ${u.role === 'editor' ? 'selected' : ''}>شريك</option>
                <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>مشاهد</option>
              </select>
              ${!isSelf ? `<button type="button" data-delete-user="${u.id}" aria-label="حذف المستخدم" class="w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-500 flex items-center justify-center"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
            </div>
          </div>

          <div class="flex items-center gap-2">
            <input type="text" data-edit-user-name="${u.id}" value="${escapeHtml(u.name)}" maxlength="24" placeholder="الاسم" class="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] font-bold text-slate-700 focus:outline-none focus:border-emerald-500" />
            <input type="text" data-edit-user-pin="${u.id}" value="${escapeHtml(u.pin || '')}" maxlength="20" placeholder="رمز الدخول PIN" class="w-28 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] font-bold num-font text-center text-slate-700 focus:outline-none focus:border-emerald-500" />
          </div>

          <div class="grid grid-cols-2 gap-1.5">
            ${PERMISSION_DEFS.map(p => {
              const checked = Boolean(u.permissions && u.permissions[p.key]);
              const lockSelfAdmin = isSelf && p.key === 'canManageUsers';
              return `
                <label class="flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${p.key === 'expensesOnly' ? 'col-span-2 bg-rose-50 text-rose-800 border border-rose-200/70' : 'bg-slate-50 text-slate-700'} ${lockSelfAdmin ? 'opacity-60' : ''}">
                  <input type="checkbox" data-perm-user="${u.id}" data-perm-key="${p.key}" ${checked ? 'checked' : ''} ${lockSelfAdmin ? 'disabled' : ''} class="accent-emerald-600 w-3.5 h-3.5 rounded" />
                  <span>${p.label}</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');
    refreshIcons();
  }

  function renderAll() {
    document.getElementById('currentMonthLabel').textContent =
      `${ARABIC_MONTHS[state.currentMonth]} ${state.currentYear}`;
    updateCurrencySymbols();
    applyPermissionsUI();

    if (activeTab === 'home') renderHome();
    else if (activeTab === 'transactions') renderTransactions();
    else if (activeTab === 'budgets') renderBudgets();
    else if (activeTab === 'goals') renderGoals();

    refreshIcons();
  }

  function openReportModal() {
    if (!requirePerm('canViewReports', 'ليس لديك صلاحية عرض التقارير')) return;
    const txs = getMonthTransactions();
    const periodLabel = `${ARABIC_MONTHS[state.currentMonth]} ${state.currentYear}`;
    document.getElementById('reportPeriodLabel').textContent = periodLabel;

    const totalIncome = txs.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
    const totalExpense = txs.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
    const net = totalIncome - totalExpense;

    const onlyExp = isExpensesOnly();
    document.getElementById('repIncomeCard').classList.toggle('hidden', onlyExp);
    document.getElementById('repNetCard').classList.toggle('hidden', onlyExp);
    const kpiGrid = document.getElementById('repKpiGrid');
    kpiGrid.className = onlyExp ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-3 gap-2';

    document.getElementById('repIncome').textContent = `${formatMoney(totalIncome)} ${state.currency}`;
    document.getElementById('repExpense').textContent = `${formatMoney(totalExpense)} ${state.currency}`;
    const repNetEl = document.getElementById('repNet');
    repNetEl.textContent = `${net >= 0 ? '+' : ''}${formatMoney(net)} ${state.currency}`;
    repNetEl.className = `text-sm font-extrabold num-font mt-0.5 ${net >= 0 ? 'text-emerald-700' : 'text-rose-600'}`;

    const spentByCat = {};
    const countByCat = {};
    txs.filter(t => t.type === 'expense').forEach(t => {
      spentByCat[t.category] = (spentByCat[t.category] || 0) + Number(t.amount || 0);
      countByCat[t.category] = (countByCat[t.category] || 0) + 1;
    });

    const sortedCats = EXPENSE_CATEGORIES
      .filter(c => (spentByCat[c.id] || 0) > 0)
      .sort((a, b) => (spentByCat[b.id] || 0) - (spentByCat[a.id] || 0));

    const topCatName = sortedCats.length > 0 ? sortedCats[0].name : 'لا يوجد';
    document.getElementById('repMetaLine').innerHTML = `
      <span>عدد المعاملات: <strong class="num-font text-slate-900">${txs.length}</strong></span>
      <span>أعلى فئة إنفاق: <strong class="text-slate-900">${escapeHtml(topCatName)}</strong></span>
    `;

    const catSummaryEl = document.getElementById('repCatSummary');
    if (sortedCats.length === 0) {
      catSummaryEl.innerHTML = '<p class="text-xs text-slate-400 text-center py-2">لا توجد مصاريف مسجلة في هذا الشهر</p>';
    } else {
      catSummaryEl.innerHTML = sortedCats.map(c => {
        const val = spentByCat[c.id];
        const pct = totalExpense > 0 ? Math.round((val / totalExpense) * 100) : 0;
        return `
          <div class="flex items-center justify-between bg-slate-50 rounded-xl px-3 py-2 text-xs">
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${c.color}"></span>
              <span class="font-bold text-slate-700">${escapeHtml(c.name)}</span>
              <span class="text-[10px] text-slate-400">(${countByCat[c.id]} عملية)</span>
            </div>
            <div class="flex items-center gap-2 num-font">
              <span class="text-[11px] font-semibold text-slate-500">${pct}%</span>
              <span class="font-extrabold text-slate-900">${formatMoney(val)} ${escapeHtml(state.currency)}</span>
            </div>
          </div>
        `;
      }).join('');
    }

    const txTableEl = document.getElementById('repTxTable');
    if (txs.length === 0) {
      txTableEl.innerHTML = '<p class="text-xs text-slate-400 text-center py-3">لا توجد معاملات مسجلة في هذا الشهر</p>';
    } else {
      txTableEl.innerHTML = txs.map(t => {
        const cat = getCategoryById(t.category);
        const isExp = t.type === 'expense';
        const timeTxt = t.time ? ` • ${formatArabicTime(t.time)}` : '';
        return `
          <div class="flex items-center justify-between border border-slate-100 rounded-xl px-3 py-2 text-xs">
            <div class="min-w-0">
              <p class="font-bold text-slate-800 truncate">${escapeHtml(t.note && t.note.trim() ? t.note : cat.name)}</p>
              <p class="text-[10px] text-slate-500 mt-0.5">${escapeHtml(cat.name)} • <span class="num-font">${escapeHtml(t.date)}${escapeHtml(timeTxt)}</span></p>
            </div>
            <span class="font-extrabold num-font shrink-0 mr-2 ${isExp ? 'text-rose-600' : 'text-emerald-600'}">
              ${isExp ? '-' : '+'}${formatMoney(t.amount)} ${escapeHtml(state.currency)}
            </span>
          </div>
        `;
      }).join('');
    }

    openModal('reportModal');
    refreshIcons();
  }

  function buildTextReport() {
    const txs = getMonthTransactions();
    const periodLabel = `${ARABIC_MONTHS[state.currentMonth]} ${state.currentYear}`;
    const totalIncome = txs.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
    const totalExpense = txs.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
    const net = totalIncome - totalExpense;

    const onlyExp = isExpensesOnly();
    const lines = onlyExp
      ? [
          `تقرير مصاريف ميزانيتي — ${periodLabel}`,
          `إجمالي المصاريف: ${formatMoney(totalExpense)} ${state.currency}`,
          `عدد المصاريف: ${txs.length}`,
          '--- التفاصيل ---'
        ]
      : [
          `تقرير معاملات ميزانيتي — ${periodLabel}`,
          `إجمالي الدخل: ${formatMoney(totalIncome)} ${state.currency}`,
          `إجمالي المصاريف: ${formatMoney(totalExpense)} ${state.currency}`,
          `صافي الرصيد: ${formatMoney(net)} ${state.currency}`,
          `عدد المعاملات: ${txs.length}`,
          '--- التفاصيل ---'
        ];
    txs.forEach(t => {
      const cat = getCategoryById(t.category);
      const sign = t.type === 'expense' ? '-' : '+';
      const tm = t.time ? ` (${formatArabicTime(t.time)})` : '';
      lines.push(`${t.date}${tm} | ${cat.name} | ${t.note || cat.name}: ${sign}${formatMoney(t.amount)} ${state.currency}`);
    });
    return lines.join('\n');
  }

  function copyTextReport() {
    const text = buildTextReport();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast('تم نسخ تقرير المعاملات');
      }).catch(() => fallbackCopy(text));
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('تم نسخ تقرير المعاملات');
    } catch (e) {
      showToast('تعذر النسخ التلقائي');
    }
  }

  function exportMonthCsv() {
    if (!requirePerm('canViewReports', 'ليس لديك صلاحية تصدير البيانات')) return;
    const txs = getMonthTransactions();
    if (txs.length === 0) {
      showToast('لا توجد معاملات لتصديرها في هذا الشهر');
      return;
    }
    const headers = ['التاريخ', 'الساعة', 'النوع', 'الفئة', 'الوصف', `المبلغ (${state.currency})`];
    const rows = txs.map(t => {
      const cat = getCategoryById(t.category);
      const typeLabel = t.type === 'income' ? 'دخل' : 'مصروف';
      return [t.date, formatArabicTime(t.time) || '', typeLabel, cat.name, (t.note || '').replace(/"/g, '""'), t.amount]
        .map(v => `"${v}"`).join(',');
    });
    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mizaniti-${getMonthKey(state.currentYear, state.currentMonth)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('تم تحميل ملف CSV بنجاح');
  }

  // Event Wiring
  function initEvents() {
    // Month navigation
    document.getElementById('prevMonthBtn').addEventListener('click', () => {
      state.currentMonth -= 1;
      if (state.currentMonth < 0) {
        state.currentMonth = 11;
        state.currentYear -= 1;
      }
      saveState();
      renderAll();
    });

    document.getElementById('nextMonthBtn').addEventListener('click', () => {
      state.currentMonth += 1;
      if (state.currentMonth > 11) {
        state.currentMonth = 0;
        state.currentYear += 1;
      }
      saveState();
      renderAll();
    });

    // Bottom Tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Quick actions & FAB
    document.getElementById('fabAddBtn').addEventListener('click', () => openTxModal('expense', null));
    document.getElementById('quickExpenseBtn').addEventListener('click', () => openTxModal('expense', null));
    document.getElementById('quickIncomeBtn').addEventListener('click', () => openTxModal('income', null));
    document.getElementById('quickGoalBtn').addEventListener('click', () => {
      switchTab('goals');
      if (requirePerm('canManageGoals', 'ليس لديك صلاحية إضافة أهداف ادخار')) openModal('goalModal');
    });
    document.getElementById('seeAllTxBtn').addEventListener('click', () => switchTab('transactions'));
    document.getElementById('addGoalTopBtn').addEventListener('click', () => {
      if (requirePerm('canManageGoals', 'ليس لديك صلاحية إضافة أهداف ادخار')) openModal('goalModal');
    });
    document.getElementById('openSettingsBtn').addEventListener('click', () => openModal('settingsModal'));
    document.getElementById('exportCsvBtn').addEventListener('click', exportMonthCsv);
    document.getElementById('quickReportBtn').addEventListener('click', openReportModal);
    document.getElementById('openReportBtn').addEventListener('click', openReportModal);
    document.getElementById('copyReportBtn').addEventListener('click', copyTextReport);
    document.getElementById('printReportBtn').addEventListener('click', () => window.print());
    document.getElementById('reportCsvBtn').addEventListener('click', exportMonthCsv);

    // Close modals via backdrop or X buttons
    document.querySelectorAll('[data-close-modal]').forEach(el => {
      el.addEventListener('click', () => closeModal(el.dataset.closeModal));
    });

    // Transaction Modal controls
    document.getElementById('typeExpenseBtn').addEventListener('click', () => setModalTxType('expense'));
    document.getElementById('typeIncomeBtn').addEventListener('click', () => setModalTxType('income'));

    document.querySelectorAll('.quick-amt-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const input = document.getElementById('txAmountInput');
        const current = parseFloat(input.value) || 0;
        input.value = current + Number(btn.dataset.quickAmt);
      });
    });

    document.getElementById('categoryPickerGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick-cat]');
      if (!btn) return;
      modalSelectedCategory = btn.dataset.pickCat;
      renderCategoryPicker();
    });

    document.getElementById('txForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const editId = document.getElementById('txEditId').value;
      const amount = parseFloat(document.getElementById('txAmountInput').value);
      const note = document.getElementById('txNoteInput').value.trim();
      const date = document.getElementById('txDateInput').value;
      const time = document.getElementById('txTimeInput').value || getCurrentTimeHHMM();
      if (!amount || amount <= 0 || !date) return;

      if (editId) {
        const idx = state.transactions.findIndex(t => t.id === editId);
        if (idx !== -1) {
          state.transactions[idx] = {
            ...state.transactions[idx],
            type: modalTxType,
            amount,
            category: modalSelectedCategory,
            note,
            date,
            time
          };
        }
        showToast('تم تعديل المعاملة');
      } else {
        state.transactions.unshift({
          id: 't_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
          type: modalTxType,
          amount,
          category: modalSelectedCategory,
          note,
          date,
          time,
          addedBy: getActiveUser().name
        });
        // Sync displayed month to the added transaction's month
        const parts = date.split('-');
        if (parts.length === 3) {
          state.currentYear = Number(parts[0]);
          state.currentMonth = Number(parts[1]) - 1;
        }
        showToast(modalTxType === 'income' ? 'تمت إضافة الدخل' : 'تم تسجيل المصروف');
      }
      saveState();
      closeModal('txModal');
      renderAll();
    });

    // Transactions search & filter
    document.getElementById('txSearchInput').addEventListener('input', (e) => {
      txSearchQuery = e.target.value;
      renderTransactions();
      refreshIcons();
    });

    document.querySelectorAll('.tx-filter-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        txFilterType = btn.dataset.filterType;
        document.querySelectorAll('.tx-filter-pill').forEach(b => {
          const active = b.dataset.filterType === txFilterType;
          b.className = active
            ? 'tx-filter-pill shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-900 text-white transition'
            : 'tx-filter-pill shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-white text-slate-600 border border-slate-200 transition';
        });
        renderTransactions();
        refreshIcons();
      });
    });

    document.getElementById('txCategoryFilter').addEventListener('change', (e) => {
      txFilterCategory = e.target.value;
      renderTransactions();
      refreshIcons();
    });

    // Delegated actions on main content (edit/delete tx, edit budget, deposit/delete goal)
    document.getElementById('mainContent').addEventListener('click', (e) => {
      const editTxBtn = e.target.closest('[data-edit-tx]');
      if (editTxBtn) {
        const tx = state.transactions.find(t => t.id === editTxBtn.dataset.editTx);
        if (tx) openTxModal(tx.type, tx);
        return;
      }

      const delTxBtn = e.target.closest('[data-delete-tx]');
      if (delTxBtn) {
        if (!requirePerm('canDeleteTx', 'ليس لديك صلاحية حذف المعاملات')) return;
        const id = delTxBtn.dataset.deleteTx;
        askConfirm('حذف المعاملة', 'هل أنت متأكد من حذف هذه المعاملة نهائياً؟', () => {
          state.transactions = state.transactions.filter(t => t.id !== id);
          saveState();
          renderAll();
          showToast('تم حذف المعاملة');
        });
        return;
      }

      const editBudgetBtn = e.target.closest('[data-edit-budget]');
      if (editBudgetBtn) {
        if (!requirePerm('canManageBudgets', 'ليس لديك صلاحية تعديل سقف الميزانية')) return;
        const catId = editBudgetBtn.dataset.editBudget;
        const cat = getCategoryById(catId);
        document.getElementById('budgetCatId').value = catId;
        document.getElementById('budgetModalTitle').textContent = `سقف فئة: ${cat.name}`;
        document.getElementById('budgetLimitInput').value = state.budgets[catId] || 0;
        openModal('budgetModal');
        return;
      }

      const depGoalBtn = e.target.closest('[data-deposit-goal]');
      if (depGoalBtn) {
        if (!requirePerm('canManageGoals', 'ليس لديك صلاحية تعديل الأهداف')) return;
        const gId = depGoalBtn.dataset.depositGoal;
        const goal = state.goals.find(g => g.id === gId);
        if (goal) {
          document.getElementById('depositGoalId').value = gId;
          document.getElementById('depositModalTitle').textContent = `إضافة مبلغ إلى: ${goal.name}`;
          document.getElementById('depositAmountInput').value = '';
          openModal('depositModal');
        }
        return;
      }

      const delGoalBtn = e.target.closest('[data-delete-goal]');
      if (delGoalBtn) {
        if (!requirePerm('canManageGoals', 'ليس لديك صلاحية حذف الأهداف')) return;
        const gId = delGoalBtn.dataset.deleteGoal;
        askConfirm('حذف الهدف', 'هل تريد حذف هدف الادخار هذا؟', () => {
          state.goals = state.goals.filter(g => g.id !== gId);
          saveState();
          renderAll();
          showToast('تم حذف الهدف');
        });
      }
    });

    // Budget Form
    document.getElementById('budgetForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const catId = document.getElementById('budgetCatId').value;
      const limit = Math.max(0, parseFloat(document.getElementById('budgetLimitInput').value) || 0);
      state.budgets[catId] = limit;
      saveState();
      closeModal('budgetModal');
      renderAll();
      showToast('تم تحديث الحد الشهري');
    });

    // Expense Usage Allowance
    document.getElementById('editAllowanceBtn').addEventListener('click', () => {
      if (!requirePerm('canManageBudgets', 'ليس لديك صلاحية تعديل رصيد الاستخدام')) return;
      document.getElementById('allowanceAmountInput').value = state.expenseAllowance || 0;
      openModal('allowanceModal');
    });

    document.getElementById('allowanceForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!requirePerm('canManageBudgets')) return;
      const val = Math.max(0, parseFloat(document.getElementById('allowanceAmountInput').value) || 0);
      state.expenseAllowance = val;
      saveState();
      closeModal('allowanceModal');
      renderAll();
      showToast('تم تحديث رصيد استخدام المصاريف');
    });

    // Goal Form
    document.getElementById('goalForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('goalNameInput').value.trim();
      const target = parseFloat(document.getElementById('goalTargetInput').value);
      const saved = Math.max(0, parseFloat(document.getElementById('goalSavedInput').value) || 0);
      if (!name || !target || target <= 0) return;

      state.goals.push({
        id: 'g_' + Date.now(),
        name,
        target,
        saved
      });
      saveState();
      document.getElementById('goalForm').reset();
      closeModal('goalModal');
      renderAll();
      showToast('تم إنشاء هدف الادخار');
    });

    // Deposit Form
    document.getElementById('depositForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const gId = document.getElementById('depositGoalId').value;
      const amt = parseFloat(document.getElementById('depositAmountInput').value);
      if (!amt || amt <= 0) return;
      const goal = state.goals.find(g => g.id === gId);
      if (goal) {
        goal.saved = Number(goal.saved || 0) + amt;
        saveState();
        closeModal('depositModal');
        renderAll();
        showToast('تمت إضافة المبلغ بنجاح');
      }
    });

    // Settings
    document.getElementById('currencyOptions').addEventListener('click', (e) => {
      const btn = e.target.closest('.curr-btn');
      if (!btn) return;
      state.currency = btn.dataset.currency;
      saveState();
      renderAll();
      showToast(`تم تغيير العملة إلى ${state.currency}`);
    });

    document.getElementById('restoreDemoBtn').addEventListener('click', () => {
      if (!requirePerm('canManageUsers', 'هذه العملية متاحة للمدير فقط')) return;
      closeModal('settingsModal');
      askConfirm('استعادة البيانات التجريبية', 'سيتم استبدال بياناتك الحالية بالبيانات التجريبية. هل تريد المتابعة؟', () => {
        state = createDemoState();
        saveState();
        renderAll();
        showToast('تمت استعادة البيانات التجريبية');
      });
    });

    document.getElementById('clearAllDataBtn').addEventListener('click', () => {
      if (!requirePerm('canManageUsers', 'هذه العملية متاحة للمدير فقط')) return;
      closeModal('settingsModal');
      askConfirm('مسح كل البيانات', 'سيتم حذف جميع المعاملات والأهداف لتبدأ من الصفر. هل أنت متأكد؟', () => {
        state.transactions = [];
        state.goals = [];
        saveState();
        renderAll();
        showToast('تم مسح جميع البيانات');
      });
    });

    // User Switching & Permissions Events
    document.getElementById('openUserSwitchBtn').addEventListener('click', () => {
      renderUserSwitchList();
      openModal('userSwitchModal');
    });

    const openPermsHandler = () => {
      if (!requirePerm('canManageUsers', 'إدارة الصلاحيات متاحة للمدير فقط')) return;
      closeModal('settingsModal');
      closeModal('userSwitchModal');
      renderPermissionsUsersList();
      openModal('permissionsModal');
    };
    document.getElementById('openPermissionsBtn').addEventListener('click', openPermsHandler);
    document.getElementById('switchToManagePermsBtn').addEventListener('click', openPermsHandler);

    document.getElementById('userSwitchList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-select-user]');
      if (!btn) return;
      const uid = btn.dataset.selectUser;
      const target = state.users.find(u => u.id === uid);
      if (!target) return;
      if (target.id === state.activeUserId) {
        closeModal('userSwitchModal');
        return;
      }
      if (target.pin && target.pin.trim()) {
        pendingPinUserId = target.id;
        document.getElementById('pinPromptLabel').textContent = `أدخل رمز PIN للدخول بحساب ${target.name}`;
        document.getElementById('pinVerifyInput').value = '';
        document.getElementById('pinPromptBox').classList.remove('hidden');
        document.getElementById('pinVerifyInput').focus();
      } else {
        state.activeUserId = target.id;
        setLastUserId(target.id);
        saveState(true);
        closeModal('userSwitchModal');
        renderAll();
        showToast(`تم التبديل إلى ${target.name} (${(ROLE_META[target.role] || ROLE_META.viewer).label})`);
      }
    });

    document.getElementById('pinVerifyBtn').addEventListener('click', () => {
      if (!pendingPinUserId) return;
      const target = state.users.find(u => u.id === pendingPinUserId);
      const entered = document.getElementById('pinVerifyInput').value.trim();
      if (target && entered === target.pin) {
        state.activeUserId = target.id;
        setLastUserId(target.id);
        pendingPinUserId = null;
        saveState(true);
        closeModal('userSwitchModal');
        renderAll();
        showToast(`تم الدخول بحساب ${target.name}`);
      } else {
        showToast('رمز PIN غير صحيح');
      }
    });

    document.getElementById('addUserForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!requirePerm('canManageUsers', 'إدارة المستخدمين متاحة للمدير فقط')) return;
      const name = document.getElementById('newUserNameInput').value.trim();
      const role = document.getElementById('newUserRoleSelect').value;
      const pin = document.getElementById('newUserPinInput').value.trim();
      if (!name) return;
      state.users.push({
        id: 'u_' + Date.now(),
        name,
        role,
        pin,
        permissions: getDefaultPermsForRole(role)
      });
      saveState();
      document.getElementById('addUserForm').reset();
      renderPermissionsUsersList();
      showToast(`تمت إضافة ${name} بنجاح`);
    });

    document.getElementById('permissionsUsersList').addEventListener('change', (e) => {
      if (!requirePerm('canManageUsers')) return;
      const nameInp = e.target.closest('[data-edit-user-name]');
      if (nameInp) {
        const u = state.users.find(x => x.id === nameInp.dataset.editUserName);
        const v = nameInp.value.trim();
        if (u && v) {
          u.name = v;
          saveState();
          populateLoginUserSelect();
          renderAll();
          showToast('تم تحديث الاسم');
        }
        return;
      }
      const pinInp = e.target.closest('[data-edit-user-pin]');
      if (pinInp) {
        const u = state.users.find(x => x.id === pinInp.dataset.editUserPin);
        if (u) {
          u.pin = pinInp.value.trim();
          saveState();
          showToast(`تم تحديث رمز دخول ${u.name}`);
        }
        return;
      }
      const roleSel = e.target.closest('[data-user-role]');
      if (roleSel) {
        const u = state.users.find(x => x.id === roleSel.dataset.userRole);
        if (u) {
          u.role = roleSel.value;
          u.permissions = getDefaultPermsForRole(u.role);
          saveState();
          renderPermissionsUsersList();
          renderAll();
          showToast(`تم تحديث دور ${u.name}`);
        }
        return;
      }
      const cb = e.target.closest('[data-perm-user]');
      if (cb) {
        const u = state.users.find(x => x.id === cb.dataset.permUser);
        if (u) {
          u.permissions = u.permissions || {};
          u.permissions[cb.dataset.permKey] = cb.checked;
          saveState();
          renderAll();
          showToast(`تم تحديث صلاحيات ${u.name}`);
        }
      }
    });

    document.getElementById('permissionsUsersList').addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-delete-user]');
      if (!delBtn) return;
      if (!requirePerm('canManageUsers')) return;
      const uid = delBtn.dataset.deleteUser;
      if (uid === state.activeUserId) return;
      state.users = state.users.filter(u => u.id !== uid);
      saveState();
      renderPermissionsUsersList();
      showToast('تم حذف المستخدم');
    });

    // Fingerprint Lock Events
    document.getElementById('quickLockBtn').addEventListener('click', async () => {
      state.biometric = state.biometric || { enabled: false, credentialId: '', fallbackPin: '1234' };
      if (!state.biometric.enabled || !state.biometric.credentialId) {
        const res = await registerRealBiometricIfSupported();
        state.biometric.enabled = true;
        saveState();
        updateFingerprintUI();
        if (res.ok) {
          showToast('تم ربط بصمة جهازك الحقيقية');
        } else {
          showToast(res.reason || 'سيتم القفل برمز PIN');
        }
      }
      openFingerprintLockScreen(false);
    });

    document.getElementById('toggleFingerprintBtn').addEventListener('click', async () => {
      state.biometric = state.biometric || { enabled: false, credentialId: '', fallbackPin: '1234' };
      if (state.biometric.enabled) {
        state.biometric.enabled = false;
        state.biometric.credentialId = '';
        saveState();
        updateFingerprintUI();
        showToast('تم إيقاف قفل البصمة');
      } else {
        const res = await registerRealBiometricIfSupported();
        state.biometric.enabled = true;
        saveState();
        updateFingerprintUI();
        if (res.ok) {
          showToast('تم ربط بصمة جهازك الحقيقية بنجاح');
        } else {
          showToast(res.reason || 'تم التفعيل برمز PIN البديل');
        }
      }
    });

    document.getElementById('lockNowFromSettingsBtn').addEventListener('click', () => {
      closeModal('settingsModal');
      openFingerprintLockScreen();
    });

    document.getElementById('fpScanBtn').addEventListener('click', () => verifyBiometricAndUnlock(false));

    document.getElementById('toggleLockPinFallbackBtn').addEventListener('click', () => {
      const box = document.getElementById('lockPinFallbackBox');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        document.getElementById('lockPinInput').focus();
      }
    });

    document.getElementById('lockPinSubmitBtn').addEventListener('click', () => {
      const entered = document.getElementById('lockPinInput').value.trim();
      const active = getActiveUser();
      const expected = (active && active.pin && active.pin.trim()) ? active.pin.trim() : ((state.biometric && state.biometric.fallbackPin) || '1234');
      if (entered === expected) {
        unlockAppSuccess();
      } else {
        showToast('رمز PIN غير صحيح');
      }
    });

    document.getElementById('confirmActionBtn').addEventListener('click', () => {
      const cb = pendingConfirmCallback;
      pendingConfirmCallback = null;
      closeModal('confirmModal');
      if (typeof cb === 'function') cb();
    });

    document.getElementById('saveSyncRoomBtn').addEventListener('click', () => {
      const val = document.getElementById('syncRoomInput').value;
      const clean = setSyncRoomId(val);
      document.getElementById('syncRoomInput').value = clean;
      subscribeToCloudRoom();
      showToast(`تم الربط بكود العائلة: ${clean}`);
    });

    document.getElementById('loginForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const uid = document.getElementById('loginUserSelect').value;
      const enteredPin = document.getElementById('loginPinInput').value.trim();
      const errEl = document.getElementById('loginErrorMsg');
      const user = state.users.find(u => u.id === uid);
      if (!user) {
        errEl.textContent = 'يرجى اختيار حساب صحيح';
        errEl.classList.remove('hidden');
        return;
      }
      const expectedPin = (user.pin || '').trim();
      if (expectedPin && enteredPin !== expectedPin) {
        errEl.textContent = 'رمز الدخول غير صحيح، حاول مرة أخرى';
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      state.activeUserId = user.id;
      setLastUserId(user.id);
      saveState(true);
      hideLoginScreen();
      renderAll();
      showToast(`أهلاً بك يا ${user.name}`);
    });

    document.getElementById('loginFingerprintBtn').addEventListener('click', () => {
      verifyBiometricAndUnlock(true);
    });

    document.getElementById('toggleBalanceVisBtn').addEventListener('click', () => {
      hideAdminAmounts = !hideAdminAmounts;
      renderHome();
      refreshIcons();
    });

    document.getElementById('checkUpdateBtn').addEventListener('click', () => {
      checkAppUpdate(true);
    });

    document.getElementById('logoutBtn').addEventListener('click', () => {
      closeModal('settingsModal');
      hideAdminAmounts = true;
      showLoginScreen();
      showToast('تم تسجيل الخروج');
    });
  }

  // Initialize
  populateCategoryFilter();
  initEvents();
  const lastUid = getLastUserId();
  if (lastUid && state.users.some(u => u.id === lastUid)) {
    state.activeUserId = lastUid;
  }
  renderAll();
  initCloudSync();
  checkAppUpdate(false);
  document.querySelectorAll('.app-version-label').forEach(el => { el.textContent = APP_VERSION; });
  if (state.biometric && state.biometric.enabled && state.biometric.credentialId) {
    openFingerprintLockScreen(true);
  } else {
    showLoginScreen();
  }
})();
