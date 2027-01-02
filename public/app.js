const EMOJIS = [
  '🙏', '😊', '😂', '❤️', '👍', '🔥', '🎉', '🙌',
  '😍', '😎', '🤔', '😭', '🥳', '✨', '💯', '👌',
  '🤝', '😁', '🤩', '😇', '😅', '👏', '☕', '🚀',
];

const QUICK_REACTIONS = ['❤️', '🙏', '😂', '👍', '🔥'];

const STORY_GRADIENTS = [
  'linear-gradient(135deg, #007a64, #00a884)',
  'linear-gradient(135deg, #b45309, #f59e0b)',
  'linear-gradient(135deg, #4f46e5, #06b6d4)',
  'linear-gradient(135deg, #be185d, #f43f5e)',
  'linear-gradient(135deg, #1e293b, #475569)',
];

const IG_FILTERS = [
  { id: 'normal', label: 'Normal' },
  { id: 'clarendon', label: 'Clarendon' },
  { id: 'gingham', label: 'Gingham' },
  { id: 'moon', label: 'Moon' },
  { id: 'lark', label: 'Lark' },
  { id: 'reyes', label: 'Reyes' },
  { id: 'juno', label: 'Juno' },
  { id: 'valencia', label: 'Valencia' },
  { id: 'warmgold', label: 'Warm Gold' },
];

const state = {
  token: localStorage.getItem('fc_token') || '',
  me: null,
  friends: [],
  groups: [],
  stories: [],
  posts: [],
  feedSavedOnly: false,
  activeNav: 'chats',
  activeChat: null,
  messages: [],
  hasOlderMessages: false,
  loadingOlderMessages: false,
  replyTo: null,
  chatMedia: null, // { data, type, name, mime }
  postImageData: null,
  postFilter: 'normal',
  postSong: null, // { id, title, start, end }
  draftAvatarData: undefined, // undefined = unchanged, null = removed, string = new DP
  storyMedia: null, // { data, type, name, mime }
  storyFilter: 'normal',
  storySong: null, // { id, title, start, end }
  storyBg: STORY_GRADIENTS[0],
  storyMuted: false,
  playingPostId: null,
  musicPickerTarget: null, // 'post' | 'story'
  storyViewer: { bucketIndex: 0, itemIndex: 0 },
  filter: 'all',
  search: '',
  typingMap: new Map(),
  ws: null,
  reconnectTimer: null,
  authMode: 'login',
  typingTimer: null,
  isTypingSent: false,
};

// DOM refs
const authView = document.getElementById('auth-view');
const appView = document.getElementById('app-view');
const appFrame = document.querySelector('.app-frame');
const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');
const authForm = document.getElementById('auth-form');
const authUsername = document.getElementById('auth-username');
const authPassword = document.getElementById('auth-password');
const authError = document.getElementById('auth-error');
const authSubmit = document.getElementById('auth-submit');
const authGreeting = document.getElementById('auth-greeting');
const inviteField = document.getElementById('invite-field');
const authInvite = document.getElementById('auth-invite');
const passwordHint = document.getElementById('password-hint');
const togglePasswordBtn = document.getElementById('toggle-password');

const navChatsBtn = document.getElementById('nav-chats');
const navStatusBtn = document.getElementById('nav-status');
const navFeedBtn = document.getElementById('nav-feed');
const navExploreBtn = document.getElementById('nav-explore');
const chatsWorkspace = document.getElementById('chats-workspace');
const statusWorkspace = document.getElementById('status-workspace');
const feedWorkspace = document.getElementById('feed-workspace');
const exploreWorkspace = document.getElementById('explore-workspace');
const statusListEl = document.getElementById('status-list');

const meAvatar = document.getElementById('me-avatar');
const meUsername = document.getElementById('me-username');
const meBio = document.getElementById('me-bio');
const searchInput = document.getElementById('search-input');
const chatListEl = document.getElementById('chat-list');
const filterPills = document.querySelectorAll('.pill[data-filter]');
const sidebarStoriesEl = document.getElementById('sidebar-stories');
const feedStoriesEl = document.getElementById('feed-stories');

const emptyState = document.getElementById('empty-state');
const activeChatEl = document.getElementById('active-chat');
const activeAvatar = document.getElementById('active-avatar');
const activeTitle = document.getElementById('active-title');
const activeSubtitle = document.getElementById('active-subtitle');
const messagesScroll = document.getElementById('messages-scroll');
const messagesList = document.getElementById('messages-list');

const chatImageBar = document.getElementById('chat-image-bar');
const chatImagePreview = document.getElementById('chat-image-preview');
const chatMediaLabel = document.getElementById('chat-media-label');
const chatPhotoInput = document.getElementById('chat-photo-input');

const replyBar = document.getElementById('reply-bar');
const replyBarAuthor = document.getElementById('reply-bar-author');
const replyBarText = document.getElementById('reply-bar-text');
const replyCancel = document.getElementById('reply-cancel');

const composerForm = document.getElementById('composer-form');
const messageInput = document.getElementById('message-input');
const emojiBtn = document.getElementById('emoji-btn');
const emojiPopover = document.getElementById('emoji-popover');

const postMeAvatar = document.getElementById('post-me-avatar');
const postForm = document.getElementById('post-form');
const postCaptionInput = document.getElementById('post-caption-input');
const postPhotoInput = document.getElementById('post-photo-input');
const postImagePreviewWrap = document.getElementById('post-image-preview-wrap');
const postImagePreview = document.getElementById('post-image-preview');
const postFilterStrip = document.getElementById('post-filter-strip');
const postSongLabel = document.getElementById('post-song-label');
const postSongClearBtn = document.getElementById('post-song-clear-btn');
const postSongOpenBtn = document.getElementById('post-song-open-btn');
const postsListEl = document.getElementById('posts-list');
const feedTabAll = document.getElementById('feed-tab-all');
const feedTabSaved = document.getElementById('feed-tab-saved');
const exploreGridEl = document.getElementById('explore-grid');

const storyViewerModal = document.getElementById('story-viewer-modal');
const storyProgressBars = document.getElementById('story-progress-bars');
const storyViewerAvatar = document.getElementById('story-viewer-avatar');
const storyViewerName = document.getElementById('story-viewer-name');
const storyViewerTime = document.getElementById('story-viewer-time');
const storyViewerStage = document.getElementById('story-viewer-stage');
const storyViewerImg = document.getElementById('story-viewer-img');
const storyViewerMedia = document.getElementById('story-viewer-media');
const storyViewerText = document.getElementById('story-viewer-text');
const storyViewerFooter = document.getElementById('story-viewer-footer');
const storyViewerMusic = document.getElementById('story-viewer-music');
const storyViewerMute = document.getElementById('story-viewer-mute');
const storyViewerDelete = document.getElementById('story-viewer-delete');
const storyReplyDock = document.getElementById('story-reply-dock');
const storyReplyForm = document.getElementById('story-reply-form');
const storyReplyInput = document.getElementById('story-reply-input');

const storyCreateModal = document.getElementById('story-create-modal');
const storyPreviewBox = document.getElementById('story-preview-box');
const storyPhotoPreview = document.getElementById('story-photo-preview');
const storyMediaPreview = document.getElementById('story-media-preview');
const storyTextInput = document.getElementById('story-text-input');
const storyPhotoInput = document.getElementById('story-photo-input');
const storyBgPicker = document.getElementById('story-bg-picker');
const storyFilterStrip = document.getElementById('story-filter-strip');
const storySongLabel = document.getElementById('story-song-label');
const storySongClearBtn = document.getElementById('story-song-clear-btn');
const storySongOpenBtn = document.getElementById('story-song-open-btn');

const musicPickerModal = document.getElementById('music-picker-modal');
const musicSearchForm = document.getElementById('music-search-form');
const musicSearchInput = document.getElementById('music-search-input');
const musicResultsList = document.getElementById('music-results-list');
const musicUploadPanel = document.getElementById('music-upload-panel');
const musicFileInput = document.getElementById('music-file-input');
const musicUrlForm = document.getElementById('music-url-form');
const musicUrlInput = document.getElementById('music-url-input');
let musicSourceMode = 'yt';
const musicTrimPanel = document.getElementById('music-trim-panel');
const musicTrimTitle = document.getElementById('music-trim-title');
const musicPlayPauseBtn = document.getElementById('music-playpause-btn');
const musicBackBtn = document.getElementById('music-back-btn');
const musicForwardBtn = document.getElementById('music-forward-btn');
const musicSeekSlider = document.getElementById('music-seek-slider');
const musicCurrentTime = document.getElementById('music-current-time');
const musicTotalTime = document.getElementById('music-total-time');
const musicTrimStartSlider = document.getElementById('music-trim-start-slider');
const musicTrimEndSlider = document.getElementById('music-trim-end-slider');
const musicTrimStartInput = document.getElementById('music-trim-start-input');
const musicTrimEndInput = document.getElementById('music-trim-end-input');
const musicTrimDuration = document.getElementById('music-trim-duration');
const musicUseTrimBtn = document.getElementById('music-use-trim-btn');

const profileModal = document.getElementById('profile-modal');
const profileModalBody = document.getElementById('profile-modal-body');

const groupModal = document.getElementById('group-modal');
const groupForm = document.getElementById('group-form');
const groupNameInput = document.getElementById('group-name-input');
const groupFriendsList = document.getElementById('group-friends-list');
const groupError = document.getElementById('group-error');

const bioModal = document.getElementById('bio-modal');
const navAdminBtn = document.getElementById('nav-admin');
const adminModal = document.getElementById('admin-modal');
const adminError = document.getElementById('admin-error');
const adminReportsList = document.getElementById('admin-reports-list');
const adminUsersList = document.getElementById('admin-users-list');
const adminStatsEl = document.getElementById('admin-stats');
const adminPostsList = document.getElementById('admin-posts-list');
const adminStoriesList = document.getElementById('admin-stories-list');
const adminAnnouncementInput = document.getElementById('admin-announcement-input');
const adminAnnouncementPublishBtn = document.getElementById('admin-announcement-publish');
const adminAnnouncementClearBtn = document.getElementById('admin-announcement-clear');
const announcementBanner = document.getElementById('announcement-banner');
const announcementTextEl = document.getElementById('announcement-text');
const announcementDismissBtn = document.getElementById('announcement-dismiss');
const bioForm = document.getElementById('bio-form');
const bioInput = document.getElementById('bio-input');
const dpSettingsPreview = document.getElementById('dp-settings-preview');
const dpPhotoInput = document.getElementById('dp-photo-input');
const dpRemoveBtn = document.getElementById('dp-remove-btn');

// ---------- Theme & Palette ----------
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('fc_theme', theme);
}

function applyPalette(palette) {
  document.documentElement.setAttribute('data-palette', palette);
  localStorage.setItem('fc_palette', palette);
  document.querySelectorAll('.palette-chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.palette === palette);
  });
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

applyTheme(localStorage.getItem('fc_theme') || 'dark');
applyPalette(localStorage.getItem('fc_palette') || 'aurora');
document.getElementById('auth-theme-toggle').addEventListener('click', toggleTheme);
document.getElementById('app-theme-toggle').addEventListener('click', toggleTheme);
document.querySelectorAll('.palette-chip').forEach((chip) => {
  chip.addEventListener('click', () => applyPalette(chip.dataset.palette));
});

// ---------- Helpers ----------
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeColor(color) {
  return /^#[0-9a-fA-F]{3,8}$/.test(String(color || '')) ? color : '#d97706';
}

function safeGradient(value) {
  const v = String(value || '');
  if (/^linear-gradient\([0-9a-zA-Z#(),. %\-]+\)$/.test(v)) return v;
  return STORY_GRADIENTS[0];
}

function safeFilterName(value) {
  return IG_FILTERS.some((f) => f.id === value) ? value : 'normal';
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(name || '?').slice(0, 2).toUpperCase();
}

function setAvatarContent(el, name, color, avatarData) {
  if (!el) return;
  el.style.background = safeColor(color);
  el.innerHTML = '';
  if (avatarData) {
    const img = document.createElement('img');
    img.src = avatarData;
    img.alt = name || 'DP';
    el.appendChild(img);
  } else {
    el.textContent = initials(name);
  }
}

function formatClock(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatSidebarTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return formatClock(ts);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatDateDivider(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function formatLastSeen(ts) {
  if (!ts) return 'offline';
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return `last seen today at ${formatClock(ts)}`;
  return `last seen ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${formatClock(ts)}`;
}

function compressImageFile(file, maxDim = 960) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ---------- Media attachments (chat + story) ----------
// Images/GIF, video, audio, PDF and common documents/ZIP, max 4 MB.
// The server re-validates the data URL MIME against the same allowlist;
// dangerous types (html, svg, js, exe, sh, bat, ...) are blocked.
const MAX_MEDIA_BYTES = 4 * 1024 * 1024;
const MEDIA_EXTENSIONS = {
  jpg: ['image/jpeg', 'image'], jpeg: ['image/jpeg', 'image'], png: ['image/png', 'image'],
  gif: ['image/gif', 'image'], webp: ['image/webp', 'image'], bmp: ['image/bmp', 'image'],
  avif: ['image/avif', 'image'],
  mp4: ['video/mp4', 'video'], webm: ['video/webm', 'video'], mov: ['video/quicktime', 'video'],
  mp3: ['audio/mpeg', 'audio'], wav: ['audio/wav', 'audio'], ogg: ['audio/ogg', 'audio'],
  m4a: ['audio/x-m4a', 'audio'], aac: ['audio/aac', 'audio'],
  pdf: ['application/pdf', 'pdf'], txt: ['text/plain', 'file'],
  doc: ['application/msword', 'file'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'file'],
  xls: ['application/vnd.ms-excel', 'file'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'file'],
  ppt: ['application/vnd.ms-powerpoint', 'file'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'file'],
  zip: ['application/zip', 'file'],
};
const ALLOWED_MEDIA_MIMES = new Set(Object.values(MEDIA_EXTENSIONS).map(([mime]) => mime));

function mediaLabel(media) {
  if (!media) return '';
  const type = media.media_type || media.type;
  const name = media.media_name || media.name;
  if (type === 'video') return '🎥 Video';
  if (type === 'audio') return '🎵 Audio';
  if (type === 'pdf') return name ? `📄 ${name}` : '📄 PDF';
  if (type === 'file') return name ? `📎 ${name}` : '📎 File';
  if (type === 'image' || media.image_data || media.data) return '📷 Photo';
  return '';
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Returns { data, type, name, mime }. Throws with a user-facing message.
async function readMediaFile(file, imageMaxDim = 900) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const known = MEDIA_EXTENSIONS[ext];
  const declaredMime = (file.type || '').toLowerCase();
  if (!known || (declaredMime && declaredMime !== 'application/octet-stream' && !ALLOWED_MEDIA_MIMES.has(declaredMime))) {
    throw new Error('This file type is not allowed. Send image, GIF, video, audio, PDF, document or ZIP files only.');
  }
  const [mime, type] = known;
  if (file.size > MAX_MEDIA_BYTES && !(type === 'image' && ext !== 'gif')) {
    throw new Error('File is too large. Maximum size is 4 MB.');
  }
  let data;
  if (type === 'image' && ext !== 'gif') {
    data = await compressImageFile(file, imageMaxDim); // JPEG, keeps size small
    return { data, type, name: file.name, mime: 'image/jpeg' };
  }
  const raw = await readFileAsDataUrl(file);
  // Normalize the prefix to the canonical MIME for the extension; the
  // server still validates it against its allowlist.
  data = String(raw).replace(/^data:[^;,]*/, `data:${mime}`);
  return { data, type, name: file.name, mime };
}

function mediaFromRow(row) {
  if (!row?.image_data && !row?.data) return null;
  return {
    data: row.image_data || row.data,
    type: row.media_type || row.type || 'image',
    name: row.media_name || row.name || null,
  };
}

// Builds a safe DOM element for a media attachment (filename via
// textContent only). Returns null for images handled by existing <img>.
function createMediaElement(media, { story = false } = {}) {
  if (!media?.data) return null;
  if (media.type === 'video') {
    const video = document.createElement('video');
    video.className = story ? 'story-media-video' : 'bubble-video';
    video.src = media.data;
    video.controls = true;
    video.playsInline = true;
    if (story) {
      video.autoplay = true;
      video.loop = true;
      video.muted = true; // starts muted; mute toggle can unmute
    }
    return video;
  }
  if (media.type === 'audio') {
    const wrap = document.createElement('div');
    wrap.className = story ? 'story-media-audio' : 'bubble-audio';
    const label = document.createElement('div');
    label.className = 'media-file-name';
    label.textContent = `🎵 ${media.name || 'Audio'}`;
    const audio = document.createElement('audio');
    audio.src = media.data;
    audio.controls = true;
    if (story) audio.loop = true;
    wrap.append(label, audio);
    return wrap;
  }
  if (media.type === 'pdf' || media.type === 'file') {
    const link = document.createElement('a');
    link.className = story ? 'story-media-file' : 'bubble-file';
    link.href = media.data;
    link.download = media.name || (media.type === 'pdf' ? 'document.pdf' : 'file');
    link.rel = 'noopener';
    link.target = '_blank';
    const icon = document.createElement('span');
    icon.textContent = media.type === 'pdf' ? '📄' : '📎';
    const name = document.createElement('span');
    name.className = 'media-file-name';
    name.textContent = media.name || (media.type === 'pdf' ? 'PDF document' : 'File');
    const hint = document.createElement('span');
    hint.className = 'media-file-hint';
    hint.textContent = 'Tap to download';
    link.append(icon, name, hint);
    return link;
  }
  return null;
}

const BACKEND_URL = (window.BACKEND_URL || '').replace(/\/$/, '');

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(`${BACKEND_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

// ---------- Auth UI ----------
function setAuthMode(mode) {
  state.authMode = mode;
  tabLogin.classList.toggle('active', mode === 'login');
  tabRegister.classList.toggle('active', mode === 'register');
  tabLogin.setAttribute('aria-selected', String(mode === 'login'));
  tabRegister.setAttribute('aria-selected', String(mode === 'register'));
  authSubmit.textContent = mode === 'login' ? 'Sign In' : 'Create Account';
  authPassword.setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
  if (authGreeting) {
    authGreeting.textContent =
      mode === 'login'
        ? 'Jay Swaminarayan • Sign in to continue'
        : 'Jay Swaminarayan • Create your account';
  }
  if (inviteField) inviteField.classList.toggle('hidden', mode !== 'register');
  if (passwordHint) passwordHint.classList.toggle('hidden', mode !== 'register');
  authError.classList.add('hidden');
}

tabLogin.addEventListener('click', () => setAuthMode('login'));
tabRegister.addEventListener('click', () => setAuthMode('register'));
togglePasswordBtn.addEventListener('click', () => {
  authPassword.type = authPassword.type === 'password' ? 'text' : 'password';
});

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.classList.add('hidden');
  const username = authUsername.value.trim();
  const password = authPassword.value;
  if (!username || !password) {
    authError.textContent = 'Please enter both username and password.';
    authError.classList.remove('hidden');
    return;
  }
  if (state.authMode === 'register' && password.length < 8) {
    authError.textContent = 'Password must be at least 8 characters.';
    authError.classList.remove('hidden');
    return;
  }
  authSubmit.disabled = true;
  try {
    const endpoint = state.authMode === 'login' ? '/api/login' : '/api/register';
    const data = await api(endpoint, {
      method: 'POST',
      body: JSON.stringify({
        username,
        password,
        invite_code: state.authMode === 'register' ? authInvite?.value.trim() || '' : undefined,
      }),
    });
    state.token = data.token;
    state.me = data.user;
    localStorage.setItem('fc_token', data.token);
    authPassword.value = '';
    await enterApp();
  } catch (err) {
    authError.textContent = err.message;
    authError.classList.remove('hidden');
  } finally {
    authSubmit.disabled = false;
  }
});

// ---------- App Initialization & Navigation ----------
async function boot() {
  if (!state.token) {
    showAuth();
    return;
  }
  try {
    const { user } = await api('/api/me');
    state.me = user;
    await enterApp();
  } catch {
    localStorage.removeItem('fc_token');
    state.token = '';
    showAuth();
  }
}

// ---------- Announcement banner (set by admin) ----------
let currentAnnouncement = null;
function showAnnouncement(text) {
  currentAnnouncement = text || null;
  if (!announcementBanner) return;
  if (!currentAnnouncement || localStorage.getItem('fc_announcement_dismissed') === currentAnnouncement) {
    announcementBanner.classList.add('hidden');
    return;
  }
  announcementTextEl.textContent = currentAnnouncement;
  announcementBanner.classList.remove('hidden');
}
async function loadAnnouncement() {
  try {
    const data = await api('/api/announcement');
    showAnnouncement(data.announcement || null);
  } catch {
    showAnnouncement(null);
  }
}
if (announcementDismissBtn) {
  announcementDismissBtn.addEventListener('click', () => {
    if (currentAnnouncement) {
      localStorage.setItem('fc_announcement_dismissed', currentAnnouncement);
    }
    announcementBanner.classList.add('hidden');
  });
}

function showAuth() {
  showAnnouncement(null);
  if (state.ws) {
    state.ws.close();
    state.ws = null;
  }
  authView.classList.remove('hidden');
  appView.classList.add('hidden');
}

async function enterApp() {
  authView.classList.add('hidden');
  appView.classList.remove('hidden');
  renderMe();
  loadAnnouncement();
  await Promise.all([loadChats(), loadStories(), loadPosts()]);
  connectWebSocket();
}

function renderMe() {
  if (!state.me) return;
  setAvatarContent(meAvatar, state.me.username, state.me.avatar_color, state.me.avatar_data);
  meUsername.textContent = state.me.username;
  meBio.textContent = state.me.bio || 'Jay Swaminarayan! Happy to connect.';
  setAvatarContent(postMeAvatar, state.me.username, state.me.avatar_color, state.me.avatar_data);
  if (navAdminBtn) navAdminBtn.classList.toggle('hidden', !state.me.is_admin);
}

function switchNav(tab) {
  state.activeNav = tab;
  navChatsBtn.classList.toggle('active', tab === 'chats');
  navStatusBtn.classList.toggle('active', tab === 'status');
  navFeedBtn.classList.toggle('active', tab === 'feed');
  navExploreBtn.classList.toggle('active', tab === 'explore');
  chatsWorkspace.classList.toggle('hidden', tab !== 'chats');
  statusWorkspace.classList.toggle('hidden', tab !== 'status');
  feedWorkspace.classList.toggle('hidden', tab !== 'feed');
  exploreWorkspace.classList.toggle('hidden', tab !== 'explore');
  if (tab === 'status') {
    loadStories();
  } else if (tab === 'feed') {
    loadStories();
    loadPosts();
  } else if (tab === 'explore') {
    renderExplore();
  }
}

navChatsBtn.addEventListener('click', () => switchNav('chats'));
navStatusBtn.addEventListener('click', () => switchNav('status'));
navFeedBtn.addEventListener('click', () => switchNav('feed'));
navExploreBtn.addEventListener('click', () => switchNav('explore'));

document.getElementById('status-add-btn').addEventListener('click', openCreateStoryModal);
document.getElementById('status-add-hero-btn').addEventListener('click', openCreateStoryModal);

async function loadChats() {
  const data = await api('/api/chats');
  state.friends = data.friends || [];
  state.groups = data.groups || [];
  renderChatList();
  if (state.activeNav === 'explore') renderExplore();
}

// ---------- WebSocket ----------
function connectWebSocket() {
  if (state.ws) state.ws.close();
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  const wsBase = BACKEND_URL
    ? BACKEND_URL.replace(/^http/, 'ws')
    : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
  const ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(state.token)}`);
  state.ws = ws;

  ws.addEventListener('message', (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    handleWsEvent(payload);
  });

  ws.addEventListener('close', (ev) => {
    if (ev.code === 4001) {
      localStorage.removeItem('fc_token');
      state.token = '';
      showAuth();
      return;
    }
    if (state.token && !state.reconnectTimer) {
      state.reconnectTimer = setTimeout(connectWebSocket, 2500);
    }
  });
}

function handleWsEvent(ev) {
  if (ev.type === 'user:joined') {
    if (!state.friends.some((f) => f.id === ev.user.id)) {
      state.friends.push({ ...ev.user, online: true, last_message: null, unread_count: 0 });
      renderChatList();
      if (state.activeNav === 'explore') renderExplore();
    }
  } else if (ev.type === 'user:updated') {
    const f = state.friends.find((x) => x.id === ev.user.id);
    if (f) {
      f.bio = ev.user.bio;
      f.avatar_data = ev.user.avatar_data;
      renderChatList();
      if (state.activeChat?.type === 'dm' && state.activeChat.id === ev.user.id) updateActiveHeader();
      if (state.activeNav === 'explore') renderExplore();
    }
    loadStories();
    if (state.activeNav === 'feed') loadPosts();
  } else if (ev.type === 'presence') {
    const friend = state.friends.find((f) => f.id === ev.userId);
    if (friend) {
      friend.online = ev.online;
      friend.last_seen = ev.last_seen;
      renderChatList();
      if (state.activeChat?.type === 'dm' && state.activeChat.id === ev.userId) updateActiveHeader();
    }
  } else if (ev.type === 'dm:new') {
    const msg = ev.message;
    const otherId = msg.sender_id === state.me.id ? msg.receiver_id : msg.sender_id;
    const friend = state.friends.find((f) => f.id === otherId);
    if (friend) {
      friend.last_message = { ...msg, content: msg.content || mediaLabel(msg) };
      const isViewing = state.activeChat?.type === 'dm' && state.activeChat.id === otherId;
      if (msg.sender_id !== state.me.id && !isViewing) {
        friend.unread_count = (friend.unread_count || 0) + 1;
      }
    }
    if (state.activeChat?.type === 'dm' && state.activeChat.id === otherId) {
      appendOrUpdateMessage(msg, ev.clientTempId);
      if (msg.sender_id !== state.me.id && state.ws?.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ type: 'dm:read', friendId: otherId }));
      }
    }
    renderChatList();
  } else if (ev.type === 'message:error') {
    // Server rejected the message: remove the optimistic copy instead of
    // leaving it looking sent when the other person never received it.
    if (ev.clientTempId) {
      state.messages = state.messages.filter((m) => m.clientTempId !== ev.clientTempId);
      renderMessages();
    }
    alert(ev.error || 'Message could not be sent. Please try again.');
  } else if (ev.type === 'dm:read') {
    if (state.activeChat?.type === 'dm' && state.activeChat.id === ev.readerId) {
      for (const m of state.messages) {
        if (m.sender_id === state.me.id && !m.read_at) m.read_at = ev.readAt;
      }
      renderMessages();
    }
  } else if (ev.type === 'dm:typing') {
    const key = `dm:${ev.userId}`;
    if (ev.isTyping) state.typingMap.set(key, 'typing...');
    else state.typingMap.delete(key);
    renderChatList();
    if (state.activeChat?.type === 'dm' && state.activeChat.id === ev.userId) updateActiveHeader();
  } else if (ev.type === 'group:created') {
    if (!state.groups.some((g) => g.id === ev.group.id)) {
      state.groups.unshift(ev.group);
      renderChatList();
    }
  } else if (ev.type === 'group:new') {
    const msg = ev.message;
    const group = state.groups.find((g) => g.id === msg.group_id);
    if (group) {
      group.last_message = { ...msg, content: msg.content || mediaLabel(msg) };
    }
    if (state.activeChat?.type === 'group' && state.activeChat.id === msg.group_id) {
      appendOrUpdateMessage(msg, ev.clientTempId);
    }
    renderChatList();
  } else if (ev.type === 'group:typing') {
    const key = `group:${ev.groupId}`;
    if (ev.isTyping) state.typingMap.set(key, `${ev.username} is typing...`);
    else state.typingMap.delete(key);
    renderChatList();
    if (state.activeChat?.type === 'group' && state.activeChat.id === ev.groupId) updateActiveHeader();
  } else if (ev.type === 'message:reacted') {
    const m = state.messages.find((x) => x.id === ev.messageId);
    if (m) {
      m.reactions = ev.reactions;
      renderMessages();
    }
  } else if (ev.type === 'message:unsent') {
    const m = state.messages.find((x) => x.id === ev.messageId);
    if (m) {
      m.deleted_at = ev.deleted_at;
      m.content = '';
      m.image_data = null;
      m.media_type = null;
      m.media_name = null;
      m.reactions = [];
      renderMessages();
    }
  } else if (ev.type === 'story:new' || ev.type === 'story:deleted') {
    loadStories();
  } else if (ev.type === 'group:member-left') {
    loadChats();
    if (state.activeChat?.type === 'group' && state.activeChat.id === ev.groupId) {
      openChat('group', ev.groupId).catch(() => {});
    }
  } else if (ev.type === 'group:deleted') {
    state.groups = state.groups.filter((g) => g.id !== ev.groupId);
    if (state.activeChat?.type === 'group' && state.activeChat.id === ev.groupId) {
      state.activeChat = null;
      activeChatEl.classList.add('hidden');
      emptyState.classList.remove('hidden');
    }
    renderChatList();
  } else if (ev.type === 'announcement:updated') {
    showAnnouncement(ev.announcement || null);
  } else if (ev.type === 'user:banned' || ev.type === 'user:unbanned') {
    loadChats();
  } else if (ev.type === 'post:deleted') {
    state.posts = state.posts.filter((post) => post.id !== ev.postId);
    renderPosts();
  } else if (ev.type === 'post:new') {
    if (state.activeNav === 'feed' && !state.feedSavedOnly) {
      if (!state.posts.some((p) => p.id === ev.post.id)) {
        state.posts.unshift(ev.post);
        renderPosts();
      }
    }
  }
}

// ---------- Stories (24h) ----------
async function loadStories() {
  const data = await api('/api/stories');
  state.stories = data.stories || [];
  renderStoriesStrips();
  renderStatusWorkspaceList();
}

function renderStatusWorkspaceList() {
  if (!statusListEl || !state.me) return;
  statusListEl.innerHTML = '';

  const myBucketIndex = state.stories.findIndex((b) => b.user_id === state.me.id);
  const myBucket = myBucketIndex !== -1 ? state.stories[myBucketIndex] : null;

  // My Status Row (WhatsApp-style)
  const myRow = document.createElement('div');
  myRow.className = 'chat-item';
  const myRing = document.createElement('div');
  myRing.className = `story-ring${myBucket ? '' : ' add-ring'}`;
  const myAv = document.createElement('div');
  myAv.className = 'avatar';
  setAvatarContent(myAv, state.me.username, state.me.avatar_color, state.me.avatar_data);
  myRing.appendChild(myAv);

  const myBody = document.createElement('div');
  myBody.className = 'chat-item-body';
  myBody.innerHTML = `
    <div class="chat-item-top">
      <span class="chat-item-name">My Status</span>
      <span class="chat-item-time">${myBucket ? formatClock(myBucket.items[myBucket.items.length - 1].created_at) : ''}</span>
    </div>
    <div class="chat-item-bottom">
      <span class="chat-item-preview">${myBucket ? `${myBucket.items.length} status update(s) • Tap to view` : 'Tap to add status update'}</span>
    </div>
  `;
  myRow.append(myRing, myBody);
  myRow.addEventListener('click', () => {
    if (myBucket) openStoryViewer(myBucketIndex);
    else openCreateStoryModal();
  });
  statusListEl.appendChild(myRow);

  const others = state.stories
    .map((b, idx) => ({ b, idx }))
    .filter((x) => x.b.user_id !== state.me.id);

  const recent = others.filter((x) => x.b.has_unseen);
  const viewed = others.filter((x) => !x.b.has_unseen);

  const renderSection = (title, items) => {
    if (items.length === 0) return;
    const lbl = document.createElement('div');
    lbl.className = 'status-section-label';
    lbl.textContent = title;
    statusListEl.appendChild(lbl);

    items.forEach(({ b, idx }) => {
      const row = document.createElement('div');
      row.className = 'chat-item';
      const ring = document.createElement('div');
      ring.className = `story-ring${b.has_unseen ? '' : ' seen'}`;
      const av = document.createElement('div');
      av.className = 'avatar';
      setAvatarContent(av, b.username, b.avatar_color, b.avatar_data);
      ring.appendChild(av);

      const lastItem = b.items[b.items.length - 1];
      const body = document.createElement('div');
      body.className = 'chat-item-body';
      body.innerHTML = `
        <div class="chat-item-top">
          <span class="chat-item-name">${escapeHtml(b.username)}</span>
          <span class="chat-item-time">${formatSidebarTime(lastItem.created_at)} ${formatClock(lastItem.created_at)}</span>
        </div>
        <div class="chat-item-bottom">
          <span class="chat-item-preview">${lastItem.song_title ? `🎵 ${escapeHtml(lastItem.song_title)}` : escapeHtml(lastItem.text || mediaLabel(lastItem) || '📷 Photo status')}</span>
        </div>
      `;
      row.append(ring, body);
      row.addEventListener('click', () => openStoryViewer(idx));
      statusListEl.appendChild(row);
    });
  };

  renderSection('Recent updates', recent);
  renderSection('Viewed updates', viewed);

  if (others.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'chat-list-empty';
    empty.textContent = 'No status updates from other devotees yet.';
    statusListEl.appendChild(empty);
  }
}

function renderStoriesStrips() {
  [sidebarStoriesEl, feedStoriesEl].forEach((container) => {
    container.innerHTML = '';

    // Add Story button
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'story-bubble-btn';
    addBtn.innerHTML = `
      <div class="story-ring add-ring">
        <div class="avatar" style="background: var(--accent);">+</div>
      </div>
      <span class="story-bubble-label">Your Story</span>
    `;
    addBtn.addEventListener('click', openCreateStoryModal);
    container.appendChild(addBtn);

    state.stories.forEach((bucket, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'story-bubble-btn';
      const ring = document.createElement('div');
      ring.className = `story-ring${bucket.has_unseen ? '' : ' seen'}`;
      const av = document.createElement('div');
      av.className = 'avatar';
      setAvatarContent(av, bucket.username, bucket.avatar_color, bucket.avatar_data);
      ring.appendChild(av);

      const lbl = document.createElement('span');
      lbl.className = 'story-bubble-label';
      lbl.textContent = bucket.user_id === state.me.id ? 'You' : bucket.username;

      btn.append(ring, lbl);
      btn.addEventListener('click', () => openStoryViewer(idx));
      container.appendChild(btn);
    });
  });
}

function formatSongTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function songTrimLabel(song) {
  if (!song) return '';
  const start = Number(song.start);
  const end = Number(song.end);
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    return `${song.title} (${formatSongTime(start)}–${formatSongTime(end)})`;
  }
  return song.title;
}

function syncSongLabel(target) {
  const song = target === 'post' ? state.postSong : state.storySong;
  const lbl = target === 'post' ? postSongLabel : storySongLabel;
  const clr = target === 'post' ? postSongClearBtn : storySongClearBtn;
  if (song) {
    lbl.textContent = songTrimLabel(song);
    if (target === 'post') lbl.style.color = 'var(--text-primary)';
    clr.classList.remove('hidden');
  } else {
    lbl.textContent = target === 'post' ? 'No song selected' : 'Add Music';
    if (target === 'post') lbl.style.color = 'var(--text-secondary)';
    clr.classList.add('hidden');
  }
}

// --- Music picker trim / seek state ---
let musicPickerSong = null; // { id, title, artist }
let musicDuration = 30; // iTunes previews are about 30s until metadata loads
let musicTrimStart = 0;
let musicTrimEnd = 30;
let musicSeekDragging = false;

function clampMusicTrim() {
  musicDuration = Math.max(1, Number(musicDuration) || 30);
  musicTrimStart = Math.min(Math.max(0, Number(musicTrimStart) || 0), Math.max(0, musicDuration - 1));
  musicTrimEnd = Math.min(Math.max(musicTrimStart + 1, Number(musicTrimEnd) || musicDuration), musicDuration);
}

function syncMusicTrimControls() {
  clampMusicTrim();
  musicTrimStartSlider.max = String(Math.max(0, musicDuration - 1));
  musicTrimEndSlider.max = String(musicDuration);
  musicSeekSlider.max = String(musicDuration);
  musicTrimStartSlider.value = String(musicTrimStart);
  musicTrimEndSlider.value = String(musicTrimEnd);
  musicTrimStartInput.value = String(Math.round(musicTrimStart * 10) / 10);
  musicTrimEndInput.value = String(Math.round(musicTrimEnd * 10) / 10);
  musicTotalTime.textContent = formatSongTime(musicDuration);
  musicTrimDuration.textContent =
    `Selected portion: ${formatSongTime(musicTrimStart)}–${formatSongTime(musicTrimEnd)} ` +
    `(${formatSongTime(musicTrimEnd - musicTrimStart)})`;
}

function applyMusicTrim(previewFromStart = false) {
  clampMusicTrim();
  syncMusicTrimControls();
  if (musicPickerSong && window.musicPlayer.currentSongId === musicPickerSong.id) {
    window.musicPlayer.setTrim(musicTrimStart, musicTrimEnd);
    if (previewFromStart) {
      window.musicPlayer.seekTo(musicTrimStart, { keepPlaying: true });
      if (!window.musicPlayer.playing) window.musicPlayer.resume();
    }
  }
}

function updateMusicPlayerUi(playerState) {
  if (!musicPickerSong || !playerState || playerState.songId !== musicPickerSong.id) return;
  if (playerState.duration && Number.isFinite(playerState.duration)) {
    const wasDefaultEnd = Math.abs(musicTrimEnd - musicDuration) < 0.6;
    musicDuration = playerState.duration;
    if (wasDefaultEnd || musicTrimEnd > musicDuration) musicTrimEnd = musicDuration;
    syncMusicTrimControls();
    // Keep the player's loop end in step with the real preview duration.
    if (window.musicPlayer.trimEnd !== musicTrimEnd) {
      window.musicPlayer.setTrim(musicTrimStart, musicTrimEnd);
    }
  }
  if (!musicSeekDragging) {
    musicSeekSlider.value = String(Math.min(playerState.currentTime || 0, musicDuration));
  }
  musicCurrentTime.textContent = formatSongTime(playerState.currentTime || 0);
  musicPlayPauseBtn.textContent = playerState.playing ? '⏸ Pause' : '▶ Play';
  musicResultsList.querySelectorAll('.music-play-btn').forEach((btn) => {
    btn.textContent =
      btn.dataset.songId === musicPickerSong.id && playerState.playing ? '⏸' : '▶';
  });
}

if (window.musicPlayer) {
  window.musicPlayer.onStateChange = updateMusicPlayerUi;
  window.musicPlayer.onYouTubeError = async (failedSongId) => {
    // If an Official YouTube upload blocks embedding (error 101/150), try next search result or iTunes preview
    const currentList = Array.from(musicResultsList.querySelectorAll('.music-play-btn')).map(
      (b) => b.dataset.songId
    );
    const idx = currentList.indexOf(failedSongId);
    const nextYt = currentList.slice(idx + 1).find((id) => id && id.startsWith('yt:'));
    if (nextYt && musicPickerSong) {
      const nextTitle =
        musicResultsList.querySelector(`.music-play-btn[data-song-id="${CSS.escape(nextYt)}"]`)
          ?.closest('.music-track-row')
          ?.querySelector('strong')?.textContent || musicPickerSong.title;
      musicTrimTitle.textContent = `🎵 Switching to playable version: ${nextTitle}`;
      selectMusicForTrim({ id: nextYt, title: nextTitle, artist: 'YouTube Music', duration: musicDuration });
      return;
    }
    if (musicPickerSong?.title) {
      try {
        const res = await api(`/api/music/search?q=${encodeURIComponent(musicPickerSong.title)}`);
        const first = res.songs?.[0];
        if (first?.id) {
          musicTrimTitle.textContent = `🎵 ${first.title} — ${first.artist} (Preview)`;
          selectMusicForTrim(first);
          return;
        }
      } catch {
        // ignore
      }
    }
    window.musicPlayer.playSynth(failedSongId, musicTrimStart);
  };
}

function selectMusicForTrim(song) {
  musicPickerSong = { id: song.id, title: song.title, artist: song.artist };
  musicDuration = Number(song.duration) > 0 ? Number(song.duration) : 30;
  musicTrimStart = 0;
  musicTrimEnd = musicDuration;
  musicTrimTitle.textContent = `🎵 ${song.title} — ${song.artist}`;
  musicTrimPanel.classList.remove('hidden');
  syncMusicTrimControls();
  musicSeekSlider.value = '0';
  musicCurrentTime.textContent = '0:00';
  window.musicPlayer.play(song.id, { start: musicTrimStart, end: musicTrimEnd });
  musicPlayPauseBtn.textContent = '⏸ Pause';
  musicTrimPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function searchSongs(query) {
  musicResultsList.innerHTML = '<div class="chat-list-empty">Searching songs...</div>';
  try {
    const endpoint =
      musicSourceMode === 'yt'
        ? `/api/music/search-yt?q=${encodeURIComponent(query)}`
        : musicSourceMode === 'full'
          ? `/api/music/search-full?q=${encodeURIComponent(query)}`
          : `/api/music/search?q=${encodeURIComponent(query)}`;
    const data = await api(endpoint);
    const songs = data.songs || [];
    const fallback = (window.SONGS_LIBRARY || []).map((s) => ({
      id: s.id,
      title: s.title,
      artist: s.artist,
      artwork: '',
    }));
    const list = songs.length > 0 ? songs : fallback;
    renderMusicResults(list);
  } catch {
    renderMusicResults(
      (window.SONGS_LIBRARY || []).map((s) => ({ id: s.id, title: s.title, artist: s.artist, artwork: '' }))
    );
  }
}

function renderMusicResults(list) {
  musicResultsList.innerHTML = '';
  if (list.length === 0) {
    musicResultsList.innerHTML = '<div class="chat-list-empty">No songs found. Try another search.</div>';
    return;
  }
  list.forEach((s) => {
    const row = document.createElement('div');
    row.className = 'music-track-row';
    if (s.artwork) {
      const img = document.createElement('img');
      img.className = 'music-track-art';
      img.src = s.artwork;
      img.alt = s.title;
      row.appendChild(img);
    } else {
      const artFallback = document.createElement('div');
      artFallback.className = 'music-track-art';
      artFallback.style.display = 'grid';
      artFallback.style.placeItems = 'center';
      artFallback.textContent = '🎵';
      row.appendChild(artFallback);
    }

    const meta = document.createElement('div');
    meta.className = 'music-track-meta';
    const strong = document.createElement('strong');
    strong.textContent = s.title;
    const span = document.createElement('span');
    span.textContent = s.artist;
    meta.append(strong, span);

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'btn-secondary btn-sm music-play-btn';
    playBtn.dataset.songId = s.id;
    playBtn.textContent =
      window.musicPlayer.currentSongId === s.id && window.musicPlayer.playing ? '⏸' : '▶';
    playBtn.addEventListener('click', () => {
      if (musicPickerSong && musicPickerSong.id === s.id && window.musicPlayer.currentSongId === s.id) {
        window.musicPlayer.toggle();
      } else {
        selectMusicForTrim(s);
      }
    });

    const useBtn = document.createElement('button');
    useBtn.type = 'button';
    useBtn.className = 'btn-primary btn-sm';
    useBtn.textContent = 'Select';
    useBtn.title = 'Select and trim this song';
    useBtn.addEventListener('click', () => {
      if (musicPickerSong && musicPickerSong.id === s.id) {
        musicTrimPanel.classList.remove('hidden');
        musicTrimPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        selectMusicForTrim(s);
      }
    });

    row.append(meta, playBtn, useBtn);
    musicResultsList.appendChild(row);
  });
}

function openMusicPicker(target) {
  state.musicPickerTarget = target;
  musicPickerSong = null;
  musicTrimPanel.classList.add('hidden');
  musicPickerModal.classList.remove('hidden');
  musicSearchInput.value = '';
  searchSongs('swaminarayan bhajan');
}

postSongOpenBtn.addEventListener('click', () => openMusicPicker('post'));
storySongOpenBtn.addEventListener('click', () => openMusicPicker('story'));
postSongClearBtn.addEventListener('click', () => {
  state.postSong = null;
  syncSongLabel('post');
});
storySongClearBtn.addEventListener('click', () => {
  state.storySong = null;
  syncSongLabel('story');
});

document.getElementById('music-picker-close').addEventListener('click', () => {
  window.musicPlayer.stop();
  musicPickerModal.classList.add('hidden');
});

musicPlayPauseBtn.addEventListener('click', () => {
  if (!musicPickerSong) return;
  if (window.musicPlayer.currentSongId !== musicPickerSong.id) {
    window.musicPlayer.play(musicPickerSong.id, { start: musicTrimStart, end: musicTrimEnd });
  } else {
    window.musicPlayer.toggle();
  }
});
musicBackBtn.addEventListener('click', () => window.musicPlayer.seekBy(-10));
musicForwardBtn.addEventListener('click', () => window.musicPlayer.seekBy(10));

musicSeekSlider.addEventListener('pointerdown', () => {
  musicSeekDragging = true;
});
musicSeekSlider.addEventListener('pointerup', () => {
  musicSeekDragging = false;
});
musicSeekSlider.addEventListener('input', () => {
  const target = Number(musicSeekSlider.value);
  musicCurrentTime.textContent = formatSongTime(target);
  window.musicPlayer.seekTo(target, { keepPlaying: true });
});

musicTrimStartSlider.addEventListener('input', () => {
  musicTrimStart = Number(musicTrimStartSlider.value);
  applyMusicTrim(false);
});
musicTrimStartSlider.addEventListener('change', () => applyMusicTrim(true));
musicTrimEndSlider.addEventListener('input', () => {
  musicTrimEnd = Number(musicTrimEndSlider.value);
  applyMusicTrim(false);
});
musicTrimEndSlider.addEventListener('change', () => applyMusicTrim(true));
musicTrimStartInput.addEventListener('change', () => {
  musicTrimStart = Number(musicTrimStartInput.value);
  applyMusicTrim(true);
});
musicTrimEndInput.addEventListener('change', () => {
  musicTrimEnd = Number(musicTrimEndInput.value);
  applyMusicTrim(true);
});

musicUseTrimBtn.addEventListener('click', () => {
  if (!musicPickerSong) return;
  clampMusicTrim();
  window.musicPlayer.stop();
  const chosen = {
    id: musicPickerSong.id,
    title: `${musicPickerSong.title} — ${musicPickerSong.artist}`,
    start: Math.round(musicTrimStart * 10) / 10,
    end: Math.round(musicTrimEnd * 10) / 10,
  };
  if (state.musicPickerTarget === 'post') {
    state.postSong = chosen;
    syncSongLabel('post');
  } else {
    state.storySong = chosen;
    syncSongLabel('story');
  }
  musicPickerModal.classList.add('hidden');
});

musicSearchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = musicSearchInput.value.trim();
  if (q) searchSongs(q);
});

document.querySelectorAll('#music-source-tabs .pill').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('#music-source-tabs .pill').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    musicSourceMode = tab.dataset.source;
    const isUpload = musicSourceMode === 'upload';
    musicUploadPanel.classList.toggle('hidden', !isUpload);
    musicSearchForm.classList.toggle('hidden', isUpload);
    document.getElementById('music-quick-tags').classList.toggle('hidden', isUpload);
    musicResultsList.classList.toggle('hidden', isUpload);
    if (!isUpload) {
      searchSongs(musicSearchInput.value.trim() || 'swaminarayan bhajan');
    }
  });
});

musicFileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 3 * 1024 * 1024) {
    alert('Audio file is too large (max 3 MB).');
    e.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = reader.result;
    const title = file.name.replace(/\.[^.]+$/, '');
    selectMusicForTrim({ id: dataUrl, title, artist: 'Uploaded Full Song' });
  };
  reader.readAsDataURL(file);
  e.target.value = '';
});

musicUrlForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const url = musicUrlInput.value.trim();
  if (!url) return;
  selectMusicForTrim({ id: url, title: 'Custom Audio Track', artist: 'Direct Link' });
  musicUrlInput.value = '';
});

document.querySelectorAll('#music-quick-tags .pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('#music-quick-tags .pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    musicSearchInput.value = pill.dataset.q;
    searchSongs(pill.dataset.q);
  });
});

function renderFilterStrip(containerEl, imageData, activeFilter, onSelect) {
  containerEl.innerHTML = '';
  if (!imageData) {
    containerEl.classList.add('hidden');
    return;
  }
  containerEl.classList.remove('hidden');
  IG_FILTERS.forEach((f) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `filter-chip${activeFilter === f.id ? ' active' : ''}`;
    const img = document.createElement('img');
    img.src = imageData;
    img.className = `filter-chip-thumb filter-${f.id}`;
    img.alt = f.label;
    const lbl = document.createElement('span');
    lbl.textContent = f.label;
    btn.append(img, lbl);
    btn.addEventListener('click', () => onSelect(f.id));
    containerEl.appendChild(btn);
  });
}

function openCreateStoryModal() {
  window.musicPlayer.stop();
  storyTextInput.value = '';
  state.storyMedia = null;
  state.storyFilter = 'normal';
  state.storySong = null;
  syncSongLabel('story');
  storyPhotoPreview.className = 'hidden';
  storyMediaPreview.innerHTML = '';
  storyMediaPreview.classList.add('hidden');
  storyPreviewBox.classList.remove('has-photo');
  storyFilterStrip.classList.add('hidden');
  state.storyBg = STORY_GRADIENTS[0];
  storyPreviewBox.style.background = state.storyBg;
  storyBgPicker.innerHTML = '';
  STORY_GRADIENTS.forEach((grad, i) => {
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = `bg-swatch${i === 0 ? ' active' : ''}`;
    sw.style.background = grad;
    sw.addEventListener('click', () => {
      state.storyBg = grad;
      storyPreviewBox.style.background = grad;
      storyBgPicker.querySelectorAll('.bg-swatch').forEach((el) => el.classList.remove('active'));
      sw.classList.add('active');
    });
    storyBgPicker.appendChild(sw);
  });
  storyCreateModal.classList.remove('hidden');
}

document.getElementById('new-story-btn-mini').addEventListener('click', openCreateStoryModal);
document.getElementById('story-create-close').addEventListener('click', () => {
  window.musicPlayer.stop();
  storyCreateModal.classList.add('hidden');
});

document.getElementById('story-cycle-bg').addEventListener('click', () => {
  const idx = STORY_GRADIENTS.indexOf(state.storyBg);
  const nextIdx = (idx + 1) % STORY_GRADIENTS.length;
  state.storyBg = STORY_GRADIENTS[nextIdx];
  storyPreviewBox.style.background = state.storyBg;
  storyBgPicker.querySelectorAll('.bg-swatch').forEach((el, i) => {
    el.classList.toggle('active', i === nextIdx);
  });
});

storyPhotoInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    state.storyMedia = await readMediaFile(file, 900);
  } catch (err) {
    alert(err.message || 'Could not attach this file.');
    return;
  }
  state.storyFilter = 'normal';
  storyMediaPreview.innerHTML = '';
  if (state.storyMedia.type === 'image') {
    storyMediaPreview.classList.add('hidden');
    storyPhotoPreview.src = state.storyMedia.data;
    storyPhotoPreview.className = 'filter-normal';
    storyPreviewBox.classList.add('has-photo');
    renderFilterStrip(storyFilterStrip, state.storyMedia.data, state.storyFilter, (fid) => {
      state.storyFilter = fid;
      storyPhotoPreview.className = `filter-${fid}`;
      renderFilterStrip(storyFilterStrip, state.storyMedia.data, fid, arguments.callee);
    });
  } else {
    storyPhotoPreview.className = 'hidden';
    storyFilterStrip.classList.add('hidden');
    storyPreviewBox.classList.add('has-photo');
    const el = createMediaElement(state.storyMedia, { story: true });
    if (el) storyMediaPreview.appendChild(el);
    storyMediaPreview.classList.remove('hidden');
  }
});

document.getElementById('story-create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  window.musicPlayer.stop();
  const text = storyTextInput.value.trim();
  if (!text && !state.storyMedia) return;
  await api('/api/stories', {
    method: 'POST',
    body: JSON.stringify({
      text,
      bg_gradient: state.storyBg,
      image_data: state.storyMedia ? state.storyMedia.data : null,
      media_data: state.storyMedia ? state.storyMedia.data : null,
      media_type: state.storyMedia ? state.storyMedia.type : null,
      media_name: state.storyMedia ? state.storyMedia.name : null,
      filter_name: state.storyFilter,
      song_id: state.storySong ? state.storySong.id : null,
      song_title: state.storySong ? state.storySong.title : null,
      song_start: state.storySong ? state.storySong.start : null,
      song_end: state.storySong ? state.storySong.end : null,
    }),
  });
  storyCreateModal.classList.add('hidden');
  await loadStories();
});

function openStoryViewer(bucketIdx) {
  state.storyViewer = { bucketIndex: bucketIdx, itemIndex: 0 };
  state.storyMuted = false;
  storyViewerModal.classList.remove('hidden');
  renderStorySlide();
}

function closeStoryViewer() {
  window.musicPlayer.stop();
  storyViewerMedia.querySelectorAll('video, audio').forEach((el) => { el.pause(); el.removeAttribute('src'); });
  storyViewerMedia.innerHTML = '';
  storyViewerModal.classList.add('hidden');
  loadStories();
}

function renderStorySlide() {
  const bucket = state.stories[state.storyViewer.bucketIndex];
  if (!bucket) return closeStoryViewer();
  const item = bucket.items[state.storyViewer.itemIndex];
  if (!item) return closeStoryViewer();

  storyProgressBars.innerHTML = '';
  bucket.items.forEach((_, i) => {
    const seg = document.createElement('div');
    seg.className = `story-progress-seg${i <= state.storyViewer.itemIndex ? ' done' : ''}`;
    storyProgressBars.appendChild(seg);
  });

  storyViewerAvatar.textContent = initials(bucket.username);
  storyViewerAvatar.style.background = safeColor(bucket.avatar_color);
  storyViewerName.textContent = bucket.user_id === state.me.id ? 'Your Story' : bucket.username;
  storyViewerTime.textContent = formatClock(item.created_at);
  storyViewerStage.style.background = safeGradient(item.bg_gradient);

  const itemMedia = mediaFromRow(item);
  storyViewerMedia.querySelectorAll('video, audio').forEach((el) => el.pause());
  storyViewerMedia.innerHTML = '';
  if (itemMedia && itemMedia.type === 'image') {
    storyViewerImg.src = itemMedia.data;
    storyViewerImg.className = `filter-${safeFilterName(item.filter_name)}`;
    storyViewerStage.classList.add('has-photo');
    storyViewerMedia.classList.add('hidden');
  } else if (itemMedia) {
    storyViewerImg.className = 'hidden';
    storyViewerStage.classList.add('has-photo');
    const el = createMediaElement(itemMedia, { story: true });
    if (el) storyViewerMedia.appendChild(el);
    storyViewerMedia.classList.remove('hidden');
    const av = storyViewerMedia.querySelector('video, audio');
    if (av) {
      av.muted = itemMedia.type === 'video' ? true : state.storyMuted;
      av.play?.().catch(() => {});
    }
  } else {
    storyViewerImg.className = 'hidden';
    storyViewerMedia.classList.add('hidden');
    storyViewerStage.classList.remove('has-photo');
  }
  storyViewerText.textContent = item.text || '';

  // Avoid double audio: a chosen song plays only when the story media is
  // not itself video/audio. Video starts muted; the mute toggle unmutes it.
  const hasAudioMedia = itemMedia && (itemMedia.type === 'video' || itemMedia.type === 'audio');
  if (item.song_id && !hasAudioMedia) {
    storyViewerMute.classList.remove('hidden');
    storyViewerMute.textContent = state.storyMuted ? '🔇' : '🔊';
    storyViewerMusic.classList.remove('hidden');
    storyViewerMusic.innerHTML = `
      <span class="eq-bars"><span></span><span></span><span></span></span>
      <span>🎵 ${escapeHtml(item.song_title || 'Playing Song')}</span>
    `;
    if (!state.storyMuted) window.musicPlayer.play(item.song_id, { start: item.song_start, end: item.song_end });
    else window.musicPlayer.stop();
  } else {
    window.musicPlayer.stop();
    storyViewerMusic.classList.add('hidden');
    if (hasAudioMedia) {
      storyViewerMute.classList.remove('hidden');
      storyViewerMute.textContent = '🔇';
    } else {
      storyViewerMute.classList.add('hidden');
    }
  }

  const isMine = bucket.user_id === state.me.id;
  storyViewerDelete.classList.toggle('hidden', !isMine);
  storyViewerFooter.textContent = isMine
    ? `👁 ${item.views_count} views`
    : 'Tap right for next • Tap left for previous';
  storyReplyDock.classList.toggle('hidden', isMine);

  if (!item.viewed) {
    item.viewed = true;
    api(`/api/stories/${item.id}/view`, { method: 'POST' }).catch(() => {});
  }
}

storyViewerDelete.addEventListener('click', async () => {
  const bucket = state.stories[state.storyViewer.bucketIndex];
  const item = bucket?.items[state.storyViewer.itemIndex];
  if (!item) return;
  if (!window.confirm('Delete this story?')) return;
  await api(`/api/stories/${item.id}`, { method: 'DELETE' });
  closeStoryViewer();
});

storyViewerMute.addEventListener('click', () => {
  const av = storyViewerMedia.querySelector('video, audio');
  if (av) {
    av.muted = !av.muted;
    state.storyMuted = av.muted;
    storyViewerMute.textContent = av.muted ? '🔇' : '🔊';
    if (!av.muted) av.play?.().catch(() => {});
    return;
  }
  state.storyMuted = !state.storyMuted;
  renderStorySlide();
});

storyViewerMusic.style.cursor = 'pointer';
storyViewerMusic.addEventListener('click', () => {
  const bucket = state.stories[state.storyViewer.bucketIndex];
  const item = bucket?.items[state.storyViewer.itemIndex];
  if (!item?.song_id) return;
  if (item.media_type === 'video' || item.media_type === 'audio') return;
  state.storyMuted = false;
  window.musicPlayer.play(item.song_id, { start: item.song_start, end: item.song_end });
  storyViewerMute.textContent = '🔊';
});

storyReplyForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const bucket = state.stories[state.storyViewer.bucketIndex];
  const txt = storyReplyInput.value.trim();
  if (!bucket || !txt || state.ws?.readyState !== WebSocket.OPEN) return;
  state.ws.send(
    JSON.stringify({
      type: 'dm:send',
      receiverId: bucket.user_id,
      content: `Replied to your story: "${txt}"`,
    })
  );
  storyReplyInput.value = '';
  storyViewerFooter.textContent = '✓ Reply sent!';
});

document.querySelectorAll('.story-react-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const bucket = state.stories[state.storyViewer.bucketIndex];
    if (!bucket || state.ws?.readyState !== WebSocket.OPEN) return;
    state.ws.send(
      JSON.stringify({
        type: 'dm:send',
        receiverId: bucket.user_id,
        content: `Reacted ${btn.dataset.emoji} to your story`,
      })
    );
    storyViewerFooter.textContent = `Sent ${btn.dataset.emoji}!`;
  });
});

document.getElementById('story-next').addEventListener('click', () => {
  const bucket = state.stories[state.storyViewer.bucketIndex];
  if (!bucket) return;
  if (state.storyViewer.itemIndex + 1 < bucket.items.length) {
    state.storyViewer.itemIndex += 1;
    renderStorySlide();
  } else if (state.storyViewer.bucketIndex + 1 < state.stories.length) {
    state.storyViewer.bucketIndex += 1;
    state.storyViewer.itemIndex = 0;
    renderStorySlide();
  } else {
    closeStoryViewer();
  }
});

document.getElementById('story-prev').addEventListener('click', () => {
  if (state.storyViewer.itemIndex > 0) {
    state.storyViewer.itemIndex -= 1;
    renderStorySlide();
  } else if (state.storyViewer.bucketIndex > 0) {
    state.storyViewer.bucketIndex -= 1;
    state.storyViewer.itemIndex = 0;
    renderStorySlide();
  }
});

document.getElementById('story-viewer-close').addEventListener('click', closeStoryViewer);

// ---------- Community Feed (Posts) ----------
async function loadPosts() {
  const data = await api(`/api/posts${state.feedSavedOnly ? '?saved=1' : ''}`);
  state.posts = data.posts || [];
  renderPosts();
}

feedTabAll.addEventListener('click', () => {
  state.feedSavedOnly = false;
  feedTabAll.classList.add('active');
  feedTabSaved.classList.remove('active');
  loadPosts();
});

feedTabSaved.addEventListener('click', () => {
  state.feedSavedOnly = true;
  feedTabSaved.classList.add('active');
  feedTabAll.classList.remove('active');
  loadPosts();
});

postPhotoInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  state.postImageData = await compressImageFile(file, 1000);
  state.postFilter = 'normal';
  postImagePreview.src = state.postImageData;
  postImagePreview.className = 'filter-normal';
  postImagePreviewWrap.classList.remove('hidden');
  const updatePostFilter = (fid) => {
    state.postFilter = fid;
    postImagePreview.className = `filter-${fid}`;
    renderFilterStrip(postFilterStrip, state.postImageData, fid, updatePostFilter);
  };
  renderFilterStrip(postFilterStrip, state.postImageData, state.postFilter, updatePostFilter);
  e.target.value = '';
});

document.getElementById('post-image-remove').addEventListener('click', () => {
  state.postImageData = null;
  state.postFilter = 'normal';
  postImagePreviewWrap.classList.add('hidden');
  postFilterStrip.classList.add('hidden');
});

postForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  window.musicPlayer.stop();
  const caption = postCaptionInput.value.trim();
  if (!caption && !state.postImageData) return;
  const { post } = await api('/api/posts', {
    method: 'POST',
    body: JSON.stringify({
      caption,
      image_data: state.postImageData,
      filter_name: state.postFilter,
      song_id: state.postSong ? state.postSong.id : null,
      song_title: state.postSong ? state.postSong.title : null,
      song_start: state.postSong ? state.postSong.start : null,
      song_end: state.postSong ? state.postSong.end : null,
    }),
  });
  state.posts.unshift(post);
  postCaptionInput.value = '';
  state.postImageData = null;
  state.postFilter = 'normal';
  state.postSong = null;
  syncSongLabel('post');
  postImagePreviewWrap.classList.add('hidden');
  postFilterStrip.classList.add('hidden');
  renderPosts();
});

function buildPostCard(p) {
  const card = document.createElement('article');
  card.className = 'post-card';

  const header = document.createElement('div');
  header.className = 'post-header';
  const authorBtn = document.createElement('button');
  authorBtn.type = 'button';
  authorBtn.className = 'post-author-btn';
  authorBtn.innerHTML = `
    <div class="avatar" style="background:${safeColor(p.avatar_color)}">${escapeHtml(initials(p.username))}</div>
    <div>
      <strong>${escapeHtml(p.username)}</strong>
      <span>${formatSidebarTime(p.created_at)} • ${formatClock(p.created_at)}</span>
    </div>
  `;
  authorBtn.addEventListener('click', () => openUserProfile(p.user_id));
  header.appendChild(authorBtn);

  if (p.user_id === state.me.id) {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn';
    delBtn.title = 'Delete post';
    delBtn.innerHTML = '🗑️';
    delBtn.addEventListener('click', async () => {
      await api(`/api/posts/${p.id}`, { method: 'DELETE' });
      state.posts = state.posts.filter((x) => x.id !== p.id);
      renderPosts();
    });
    header.appendChild(delBtn);
  }
  card.appendChild(header);

  if (p.song_id) {
    const isPlaying = state.playingPostId === p.id;
    const mBtn = document.createElement('button');
    mBtn.type = 'button';
    mBtn.className = `music-badge-btn${isPlaying ? ' playing' : ''}`;
    mBtn.innerHTML = isPlaying
      ? `<span class="eq-bars"><span></span><span></span><span></span></span><span>🎵 ${escapeHtml(p.song_title || 'Song')} • Playing</span>`
      : `<span>🎵 ${escapeHtml(p.song_title || 'Song')} • Play</span>`;
    mBtn.addEventListener('click', () => {
      if (state.playingPostId === p.id) {
        window.musicPlayer.stop();
        state.playingPostId = null;
      } else {
        window.musicPlayer.play(p.song_id, { start: p.song_start, end: p.song_end });
        state.playingPostId = p.id;
      }
      renderPosts();
    });
    card.appendChild(mBtn);
  }

  if (p.image_data) {
    const mediaWrap = document.createElement('div');
    mediaWrap.className = 'post-media-wrap';
    const img = document.createElement('img');
    img.className = `post-media filter-${safeFilterName(p.filter_name)}`;
    img.src = p.image_data;
    img.alt = p.caption || 'Shared photo';
    mediaWrap.appendChild(img);
    mediaWrap.addEventListener('dblclick', async () => {
      const burst = document.createElement('div');
      burst.className = 'heart-burst';
      burst.textContent = '❤️';
      mediaWrap.appendChild(burst);
      setTimeout(() => burst.remove(), 700);
      if (!p.liked_by_me) {
        const res = await api(`/api/posts/${p.id}/like`, { method: 'POST' });
        p.liked_by_me = res.liked;
        p.likes_count = res.likes_count;
        renderPosts();
      }
    });
    card.appendChild(mediaWrap);
  }

  if (p.caption) {
    const cap = document.createElement('div');
    cap.className = 'post-caption';
    cap.textContent = p.caption;
    card.appendChild(cap);
  }

  const actionsBar = document.createElement('div');
  actionsBar.className = 'post-actions-bar';
  const left = document.createElement('div');
  left.className = 'post-actions-left';

  const likeBtn = document.createElement('button');
  likeBtn.type = 'button';
  likeBtn.className = `post-action-btn${p.liked_by_me ? ' liked' : ''}`;
  likeBtn.textContent = `${p.liked_by_me ? '❤️' : '🤍'} ${p.likes_count}`;
  likeBtn.addEventListener('click', async () => {
    const res = await api(`/api/posts/${p.id}/like`, { method: 'POST' });
    p.liked_by_me = res.liked;
    p.likes_count = res.likes_count;
    renderPosts();
  });

  const commentCountBtn = document.createElement('button');
  commentCountBtn.type = 'button';
  commentCountBtn.className = 'post-action-btn';
  commentCountBtn.textContent = `💬 ${p.comments.length}`;

  left.append(likeBtn, commentCountBtn);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = `post-action-btn${p.bookmarked_by_me ? ' saved' : ''}`;
  saveBtn.textContent = p.bookmarked_by_me ? '🔖 Saved' : '🔖 Save';
  saveBtn.addEventListener('click', async () => {
    const res = await api(`/api/posts/${p.id}/bookmark`, { method: 'POST' });
    p.bookmarked_by_me = res.bookmarked;
    renderPosts();
  });

  actionsBar.append(left, saveBtn);
  card.appendChild(actionsBar);

  const commentsBox = document.createElement('div');
  commentsBox.className = 'post-comments-box';
  for (const c of p.comments) {
    const row = document.createElement('div');
    row.className = 'comment-row';
    const strong = document.createElement('strong');
    strong.textContent = c.username;
    const span = document.createElement('span');
    span.textContent = c.content;
    row.append(strong, span);
    commentsBox.appendChild(row);
  }

  const cForm = document.createElement('form');
  cForm.className = 'comment-form';
  const cInput = document.createElement('input');
  cInput.type = 'text';
  cInput.placeholder = 'Add a comment...';
  cInput.maxLength = 400;
  const cBtn = document.createElement('button');
  cBtn.type = 'submit';
  cBtn.className = 'btn-secondary btn-sm';
  cBtn.textContent = 'Post';
  cForm.append(cInput, cBtn);
  cForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const txt = cInput.value.trim();
    if (!txt) return;
    const { comment } = await api(`/api/posts/${p.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content: txt }),
    });
    p.comments.push(comment);
    renderPosts();
  });
  commentsBox.appendChild(cForm);
  card.appendChild(commentsBox);

  return card;
}

function renderPosts() {
  postsListEl.innerHTML = '';
  if (state.posts.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'chat-list-empty';
    empty.textContent = state.feedSavedOnly
      ? 'No saved posts yet. Tap Save on any post to bookmark it here.'
      : 'No moments shared yet. Share the first post above!';
    postsListEl.appendChild(empty);
    return;
  }
  for (const p of state.posts) {
    postsListEl.appendChild(buildPostCard(p));
  }
}

// ---------- Explore & User Profiles ----------
function renderExplore() {
  exploreGridEl.innerHTML = '';
  if (state.friends.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'chat-list-empty';
    empty.textContent = 'No other devotees registered yet.';
    exploreGridEl.appendChild(empty);
    return;
  }
  for (const f of state.friends) {
    const card = document.createElement('div');
    card.className = 'devotee-card';

    const av = document.createElement('div');
    av.className = `avatar${f.online ? ' online' : ''}`;
    setAvatarContent(av, f.username, f.avatar_color, f.avatar_data);

    const h4 = document.createElement('h4');
    h4.textContent = f.username;

    const p = document.createElement('p');
    p.textContent = f.bio || 'Jay Swaminarayan! Happy to connect.';

    const actions = document.createElement('div');
    actions.className = 'devotee-card-actions';

    const followBtn = document.createElement('button');
    followBtn.type = 'button';
    followBtn.className = f.is_following ? 'btn-secondary btn-sm' : 'btn-primary btn-sm';
    followBtn.textContent = f.is_following ? 'Following' : 'Follow';
    followBtn.addEventListener('click', async () => {
      const res = await api(`/api/users/${f.id}/follow`, { method: 'POST' });
      f.is_following = res.following;
      renderExplore();
    });

    const msgBtn = document.createElement('button');
    msgBtn.type = 'button';
    msgBtn.className = 'btn-secondary btn-sm';
    msgBtn.textContent = 'Message';
    msgBtn.addEventListener('click', () => {
      switchNav('chats');
      openChat('dm', f.id);
    });

    actions.append(followBtn, msgBtn);
    card.append(av, h4, p, actions);
    av.style.cursor = 'pointer';
    av.addEventListener('click', () => openUserProfile(f.id));
    exploreGridEl.appendChild(card);
  }
}

async function openUserProfile(userId) {
  const data = await api(`/api/users/${userId}/profile`);
  const u = data.user;
  profileModalBody.innerHTML = '';

  const hero = document.createElement('div');
  hero.className = 'profile-hero-row';
  hero.innerHTML = `
    <div class="avatar${u.online ? ' online' : ''}" style="background:${safeColor(u.avatar_color)}">${escapeHtml(initials(u.username))}</div>
    <div style="flex:1">
      <h3 style="margin:0 0 4px">${escapeHtml(u.username)}</h3>
      <p style="margin:0 0 8px;font-size:0.85rem;color:var(--text-secondary)">${escapeHtml(u.bio || '')}</p>
      <div class="profile-stats">
        <span><strong>${data.posts.length}</strong> posts</span>
        <span><strong>${data.followers_count}</strong> followers</span>
        <span><strong>${data.following_count}</strong> following</span>
      </div>
    </div>
  `;
  profileModalBody.appendChild(hero);

  if (u.id !== state.me.id) {
    const btns = document.createElement('div');
    btns.className = 'modal-actions';
    const fBtn = document.createElement('button');
    fBtn.type = 'button';
    fBtn.className = data.is_following ? 'btn-secondary' : 'btn-primary';
    fBtn.textContent = data.is_following ? 'Following' : 'Follow';
    fBtn.addEventListener('click', async () => {
      await api(`/api/users/${u.id}/follow`, { method: 'POST' });
      const f = state.friends.find((x) => x.id === u.id);
      if (f) f.is_following = !data.is_following;
      openUserProfile(u.id);
    });

    const mBtn = document.createElement('button');
    mBtn.type = 'button';
    mBtn.className = 'btn-secondary';
    mBtn.textContent = 'Send Message';
    mBtn.addEventListener('click', () => {
      profileModal.classList.add('hidden');
      switchNav('chats');
      openChat('dm', u.id);
    });
    const blockBtn = document.createElement('button');
    blockBtn.type = 'button';
    blockBtn.className = 'btn-secondary';
    blockBtn.textContent = data.is_blocked_by_me ? 'Unblock' : 'Block';
    blockBtn.addEventListener('click', async () => {
      const action = data.is_blocked_by_me ? 'Unblock' : 'Block';
      if (!window.confirm(`${action} ${u.username}?`)) return;
      await api(`/api/users/${u.id}/block`, {
        method: data.is_blocked_by_me ? 'DELETE' : 'POST',
      });
      openUserProfile(u.id);
    });

    const reportBtn = document.createElement('button');
    reportBtn.type = 'button';
    reportBtn.className = 'btn-secondary';
    reportBtn.textContent = 'Report';
    reportBtn.addEventListener('click', async () => {
      const reason = window.prompt(`Why are you reporting ${u.username}?`);
      if (!reason || !reason.trim()) return;
      await api('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ target_type: 'user', target_id: u.id, reason: reason.trim() }),
      });
      alert('Report sent. Thank you.');
    });

    btns.append(fBtn, mBtn, blockBtn, reportBtn);
    profileModalBody.appendChild(btns);
  }

  profileModal.classList.remove('hidden');
}

document.getElementById('profile-modal-close').addEventListener('click', () =>
  profileModal.classList.add('hidden')
);

// ---------- Sidebar Chat List ----------
function getMergedItems() {
  const items = [];
  for (const f of state.friends) {
    items.push({
      type: 'dm',
      id: f.id,
      name: f.username,
      avatar_color: f.avatar_color,
      online: f.online,
      unread_count: f.unread_count || 0,
      last_message: f.last_message,
      sort_ts: f.last_message?.created_at || 0,
    });
  }
  for (const g of state.groups) {
    items.push({
      type: 'group',
      id: g.id,
      name: g.name,
      avatar_color: g.avatar_color,
      online: false,
      unread_count: 0,
      last_message: g.last_message,
      sort_ts: g.last_message?.created_at || g.created_at || 0,
    });
  }
  items.sort((a, b) => (b.sort_ts !== a.sort_ts ? b.sort_ts - a.sort_ts : a.name.localeCompare(b.name)));

  return items.filter((item) => {
    if (state.filter === 'unread' && item.unread_count === 0) return false;
    if (state.filter === 'groups' && item.type !== 'group') return false;
    if (state.search && !item.name.toLowerCase().includes(state.search.toLowerCase())) return false;
    return true;
  });
}

function renderChatList() {
  const items = getMergedItems();
  chatListEl.innerHTML = '';

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'chat-list-empty';
    empty.textContent =
      state.friends.length === 0 && state.groups.length === 0
        ? 'No other devotees registered yet. Share this site so others can register and chat!'
        : 'No matching chats found.';
    chatListEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const row = document.createElement('div');
    const isActive = state.activeChat && state.activeChat.type === item.type && state.activeChat.id === item.id;
    row.className = `chat-item${isActive ? ' active' : ''}`;
    row.setAttribute('role', 'listitem');

    const av = document.createElement('div');
    av.className = `avatar${item.online ? ' online' : ''}`;
    setAvatarContent(av, item.name, item.avatar_color, item.type === 'dm' ? state.friends.find((x) => x.id === item.id)?.avatar_data : null);

    const body = document.createElement('div');
    body.className = 'chat-item-body';
    const top = document.createElement('div');
    top.className = 'chat-item-top';

    const nameEl = document.createElement('span');
    nameEl.className = 'chat-item-name';
    nameEl.textContent = item.type === 'group' ? `${item.name} (Group)` : item.name;

    const timeEl = document.createElement('span');
    timeEl.className = `chat-item-time${item.unread_count > 0 ? ' unread' : ''}`;
    timeEl.textContent = item.last_message ? formatSidebarTime(item.last_message.created_at) : '';
    top.append(nameEl, timeEl);

    const bottom = document.createElement('div');
    bottom.className = 'chat-item-bottom';
    const typingText = state.typingMap.get(`${item.type}:${item.id}`);
    const preview = document.createElement('span');
    preview.className = `chat-item-preview${typingText ? ' chat-item-typing' : ''}`;

    if (typingText) {
      preview.textContent = typingText;
    } else if (item.last_message) {
      const prefix =
        item.last_message.sender_id === state.me.id
          ? 'You: '
          : item.type === 'group' && item.last_message.sender_username
            ? `${item.last_message.sender_username}: `
            : '';
      preview.textContent = `${prefix}${item.last_message.content}`;
    } else {
      preview.textContent = item.type === 'group' ? 'Group created' : 'Tap to start chatting';
    }
    bottom.appendChild(preview);

    if (item.unread_count > 0) {
      const badge = document.createElement('span');
      badge.className = 'unread-badge';
      badge.textContent = item.unread_count > 99 ? '99+' : String(item.unread_count);
      bottom.appendChild(badge);
    }

    body.append(top, bottom);
    row.append(av, body);
    row.addEventListener('click', () => openChat(item.type, item.id));
    chatListEl.appendChild(row);
  }
}

searchInput.addEventListener('input', (e) => {
  state.search = e.target.value.trim();
  renderChatList();
});

filterPills.forEach((pill) => {
  pill.addEventListener('click', () => {
    filterPills.forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    state.filter = pill.dataset.filter;
    renderChatList();
  });
});

// ---------- Active Chat ----------
async function openChat(type, id) {
  state.activeChat = { type, id };
  state.replyTo = null;
  renderReplyBar();
  appFrame.classList.add('mobile-chat-open');
  emptyState.classList.add('hidden');
  activeChatEl.classList.remove('hidden');

  if (type === 'dm') {
    const friend = state.friends.find((f) => f.id === id);
    if (friend) friend.unread_count = 0;
    const data = await api(`/api/messages/dm/${id}`);
    state.messages = data.messages || [];
    state.hasOlderMessages = Boolean(data.has_more);
    if (friend && data.friend) {
      friend.online = data.friend.online;
      friend.last_seen = data.friend.last_seen;
    }
  } else {
    const data = await api(`/api/messages/group/${id}`);
    state.messages = data.messages || [];
    state.hasOlderMessages = Boolean(data.has_more);
    const idx = state.groups.findIndex((g) => g.id === id);
    if (idx !== -1 && data.group) state.groups[idx] = { ...state.groups[idx], ...data.group };
  }

  renderChatList();
  updateActiveHeader();
  renderMessages(true);
  messageInput.focus();
}

document.getElementById('active-profile-trigger').addEventListener('click', () => {
  if (state.activeChat?.type === 'dm') {
    openUserProfile(state.activeChat.id);
  }
});

function updateActiveHeader() {
  if (!state.activeChat) return;
  const { type, id } = state.activeChat;
  const typing = state.typingMap.get(`${type}:${id}`);

  if (type === 'dm') {
    const friend = state.friends.find((f) => f.id === id);
    if (!friend) return;
    setAvatarContent(activeAvatar, friend.username, friend.avatar_color, friend.avatar_data);
    activeAvatar.className = `avatar${friend.online ? ' online' : ''}`;
    activeTitle.textContent = friend.username;
    if (typing) {
      activeSubtitle.textContent = typing;
      activeSubtitle.className = 'chat-subtitle online';
    } else if (friend.online) {
      activeSubtitle.textContent = 'online';
      activeSubtitle.className = 'chat-subtitle online';
    } else {
      activeSubtitle.textContent = formatLastSeen(friend.last_seen);
      activeSubtitle.className = 'chat-subtitle';
    }
  } else {
    const group = state.groups.find((g) => g.id === id);
    if (!group) return;
    activeAvatar.textContent = initials(group.name);
    activeAvatar.style.background = safeColor(group.avatar_color);
    activeAvatar.className = 'avatar';
    activeTitle.textContent = group.name;
    if (typing) {
      activeSubtitle.textContent = typing;
      activeSubtitle.className = 'chat-subtitle online';
    } else {
      const names = (group.members || []).map((m) => (m.id === state.me.id ? 'You' : m.username));
      activeSubtitle.textContent = names.join(', ');
      activeSubtitle.className = 'chat-subtitle';
    }
  }
}

document.getElementById('back-btn').addEventListener('click', () => {
  appFrame.classList.remove('mobile-chat-open');
});

document.getElementById('delete-chat-btn').addEventListener('click', async () => {
  if (!state.activeChat) return;
  const { type, id } = state.activeChat;
  const question =
    type === 'dm'
      ? 'Clear this chat for you only? The other person will keep their copy.'
      : 'Leave this group? The group and its messages will remain for other members.';
  if (!window.confirm(question)) return;

  if (type === 'dm') {
    await api(`/api/chats/dm/${id}`, { method: 'DELETE' });
    const f = state.friends.find((x) => x.id === id);
    if (f) {
      f.last_message = null;
      f.unread_count = 0;
    }
    state.messages = [];
    state.hasOlderMessages = false;
    renderMessages();
  } else {
    await api(`/api/chats/group/${id}`, { method: 'DELETE' });
    state.groups = state.groups.filter((g) => g.id !== id);
    state.activeChat = null;
    activeChatEl.classList.add('hidden');
    emptyState.classList.remove('hidden');
    appFrame.classList.remove('mobile-chat-open');
  }
  renderChatList();
});

// ---------- Messages, Reactions, Unsend & Photos ----------
function appendOrUpdateMessage(msg, clientTempId) {
  if (clientTempId) {
    const idx = state.messages.findIndex((m) => m.clientTempId === clientTempId);
    if (idx !== -1) {
      state.messages[idx] = msg;
      renderMessages(true);
      return;
    }
  }
  if (!state.messages.some((m) => m.id === msg.id)) {
    state.messages.push(msg);
    renderMessages(true);
  }
}

async function loadOlderMessages() {
  if (!state.activeChat || state.loadingOlderMessages) return;
  const oldest = state.messages.find((m) => m.id);
  if (!oldest) return;
  state.loadingOlderMessages = true;
  const prevHeight = messagesScroll.scrollHeight;
  try {
    const { type, id } = state.activeChat;
    const endpoint =
      type === 'dm'
        ? `/api/messages/dm/${id}?beforeId=${oldest.id}`
        : `/api/messages/group/${id}?beforeId=${oldest.id}`;
    const data = await api(endpoint);
    const existingIds = new Set(state.messages.map((m) => m.id));
    const older = (data.messages || []).filter((m) => !existingIds.has(m.id));
    state.messages = [...older, ...state.messages];
    state.hasOlderMessages = Boolean(data.has_more);
    renderMessages();
    messagesScroll.scrollTop = messagesScroll.scrollHeight - prevHeight;
  } catch (err) {
    alert(err.message || 'Could not load older messages.');
  } finally {
    state.loadingOlderMessages = false;
  }
}

function renderMessages(scrollToBottom = false) {
  messagesList.innerHTML = '';
  if (state.hasOlderMessages) {
    const olderBtn = document.createElement('button');
    olderBtn.type = 'button';
    olderBtn.className = 'btn-secondary btn-sm load-older-btn';
    olderBtn.textContent = state.loadingOlderMessages ? 'Loading...' : 'Load older messages';
    olderBtn.disabled = state.loadingOlderMessages;
    olderBtn.addEventListener('click', loadOlderMessages);
    messagesList.appendChild(olderBtn);
  }
  let lastDate = '';

  for (const m of state.messages) {
    const dateLabel = formatDateDivider(m.created_at);
    if (dateLabel !== lastDate) {
      lastDate = dateLabel;
      const div = document.createElement('div');
      div.className = 'date-divider';
      div.textContent = dateLabel;
      messagesList.appendChild(div);
    }

    const isOut = m.sender_id === state.me.id;
    const isDeleted = Boolean(m.deleted_at);
    const row = document.createElement('div');
    row.className = `msg-row ${isOut ? 'out' : 'in'}`;

    const bubble = document.createElement('div');
    bubble.className = 'bubble';

    if (!isOut && state.activeChat?.type === 'group') {
      const senderEl = document.createElement('div');
      senderEl.className = 'bubble-sender';
      senderEl.style.color = safeColor(m.sender_avatar_color);
      senderEl.textContent = m.sender_username;
      bubble.appendChild(senderEl);
    }

    if (isDeleted) {
      const unsentEl = document.createElement('div');
      unsentEl.className = 'bubble-unsent';
      unsentEl.textContent = '🚫 This message was unsent';
      bubble.appendChild(unsentEl);
    } else {
      if (m.reply_preview) {
        const replyBox = document.createElement('div');
        replyBox.className = 'bubble-reply';
        const rAuthor = document.createElement('span');
        rAuthor.className = 'bubble-reply-author';
        rAuthor.textContent = m.reply_preview.sender_username;
        const rText = document.createElement('span');
        rText.className = 'bubble-reply-text';
        rText.textContent = m.reply_preview.content;
        replyBox.append(rAuthor, rText);
        bubble.appendChild(replyBox);
      }

      const msgMedia = mediaFromRow(m);
      if (msgMedia && msgMedia.type === 'image') {
        const img = document.createElement('img');
        img.className = 'bubble-img';
        img.src = msgMedia.data;
        img.alt = msgMedia.name || 'Shared photo';
        bubble.appendChild(img);
      } else if (msgMedia) {
        const el = createMediaElement(msgMedia);
        if (el) bubble.appendChild(el);
      }

      if (m.content) {
        const textEl = document.createElement('div');
        textEl.className = 'bubble-text';
        textEl.textContent = m.content;
        bubble.appendChild(textEl);
      }
    }

    const meta = document.createElement('div');
    meta.className = 'bubble-meta';
    const timeSpan = document.createElement('span');
    timeSpan.textContent = formatClock(m.created_at);
    meta.appendChild(timeSpan);
    if (isOut && !isDeleted) {
      const ticks = document.createElement('span');
      ticks.className = `ticks${m.read_at ? ' read' : ''}`;
      ticks.textContent = m.id ? '✓✓' : '✓';
      meta.appendChild(ticks);
    }
    bubble.appendChild(meta);
    row.appendChild(bubble);

    if (m.reactions && m.reactions.length > 0 && !isDeleted) {
      const reacWrap = document.createElement('div');
      reacWrap.className = 'msg-reactions';
      for (const r of m.reactions) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `reaction-chip${r.me ? ' me' : ''}`;
        chip.textContent = `${r.emoji} ${r.count}`;
        chip.addEventListener('click', () => {
          state.ws?.send(JSON.stringify({ type: 'message:react', messageId: m.id, emoji: r.emoji }));
        });
        reacWrap.appendChild(chip);
      }
      row.appendChild(reacWrap);
    }

    if (m.id && !isDeleted) {
      const hoverBar = document.createElement('div');
      hoverBar.className = 'msg-hover-bar';
      for (const em of QUICK_REACTIONS) {
        const rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.className = 'hover-action-btn';
        rBtn.textContent = em;
        rBtn.addEventListener('click', () => {
          state.ws?.send(JSON.stringify({ type: 'message:react', messageId: m.id, emoji: em }));
        });
        hoverBar.appendChild(rBtn);
      }
      const replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'hover-action-btn';
      replyBtn.title = 'Reply';
      replyBtn.textContent = '↩';
      replyBtn.addEventListener('click', () => {
        state.replyTo = {
          id: m.id,
          sender_username: isOut ? 'You' : m.sender_username,
          content: m.content || mediaLabel(m) || '📷 Photo',
        };
        renderReplyBar();
        messageInput.focus();
      });
      hoverBar.appendChild(replyBtn);

      if (isOut) {
        const unsendBtn = document.createElement('button');
        unsendBtn.type = 'button';
        unsendBtn.className = 'hover-action-btn';
        unsendBtn.title = 'Unsend message';
        unsendBtn.textContent = '🗑';
        unsendBtn.addEventListener('click', () => {
          state.ws?.send(JSON.stringify({ type: 'message:unsend', messageId: m.id }));
        });
        hoverBar.appendChild(unsendBtn);
      }
      row.appendChild(hoverBar);
    }

    messagesList.appendChild(row);
  }

  if (scrollToBottom) messagesScroll.scrollTop = messagesScroll.scrollHeight;
}

function renderReplyBar() {
  if (!state.replyTo) {
    replyBar.classList.add('hidden');
    return;
  }
  replyBarAuthor.textContent = state.replyTo.sender_username;
  replyBarText.textContent = state.replyTo.content;
  replyBar.classList.remove('hidden');
}

replyCancel.addEventListener('click', () => {
  state.replyTo = null;
  renderReplyBar();
});

function renderChatMediaPreview() {
  chatImageBar.querySelectorAll('.chat-media-preview-el').forEach((el) => el.remove());
  if (!state.chatMedia) {
    chatImageBar.classList.add('hidden');
    chatMediaLabel.textContent = '';
    return;
  }
  if (state.chatMedia.type === 'image') {
    chatImagePreview.src = state.chatMedia.data;
    chatImagePreview.classList.remove('hidden');
  } else {
    chatImagePreview.classList.add('hidden');
    const el = createMediaElement(state.chatMedia);
    if (el) {
      el.classList.add('chat-media-preview-el');
      chatImageBar.insertBefore(el, chatMediaLabel);
    }
  }
  chatMediaLabel.textContent = `${mediaLabel(state.chatMedia)}${state.chatMedia.name && state.chatMedia.type !== 'file' && state.chatMedia.type !== 'pdf' ? ` • ${state.chatMedia.name}` : ''}`;
  chatImageBar.classList.remove('hidden');
}

chatPhotoInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    state.chatMedia = await readMediaFile(file, 900);
  } catch (err) {
    alert(err.message || 'Could not attach this file.');
    return;
  }
  renderChatMediaPreview();
});

document.getElementById('chat-image-cancel').addEventListener('click', () => {
  state.chatMedia = null;
  renderChatMediaPreview();
});

// ---------- Composer & Typing ----------
function sendTyping(isTyping) {
  if (!state.activeChat || state.ws?.readyState !== WebSocket.OPEN) return;
  if (state.isTypingSent === isTyping) return;
  state.isTypingSent = isTyping;
  if (state.activeChat.type === 'dm') {
    state.ws.send(JSON.stringify({ type: 'dm:typing', receiverId: state.activeChat.id, isTyping }));
  } else {
    state.ws.send(JSON.stringify({ type: 'group:typing', groupId: state.activeChat.id, isTyping }));
  }
}

messageInput.addEventListener('input', () => {
  messageInput.style.height = 'auto';
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 130)}px`;
  sendTyping(true);
  clearTimeout(state.typingTimer);
  state.typingTimer = setTimeout(() => sendTyping(false), 1800);
});

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    composerForm.requestSubmit();
  }
});

composerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.activeChat) return;
  const content = messageInput.value.trim();
  const media = state.chatMedia;
  const imageData = media ? media.data : null;
  if (!content && !media) return;

  const clientTempId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const replyToId = state.replyTo?.id || null;
  const target = { ...state.activeChat };

  state.messages.push({
    id: null,
    clientTempId,
    sender_id: state.me.id,
    sender_username: state.me.username,
    sender_avatar_color: state.me.avatar_color,
    content,
    image_data: imageData,
    media_type: media ? media.type : null,
    media_name: media ? media.name : null,
    reply_preview: state.replyTo
      ? { sender_username: state.replyTo.sender_username, content: state.replyTo.content }
      : null,
    reactions: [],
    created_at: Date.now(),
    read_at: null,
  });
  renderMessages(true);

  messageInput.value = '';
  messageInput.style.height = 'auto';
  state.chatMedia = null;
  renderChatMediaPreview();
  state.replyTo = null;
  renderReplyBar();
  sendTyping(false);
  clearTimeout(state.typingTimer);

  if (state.ws?.readyState === WebSocket.OPEN) {
    if (target.type === 'dm') {
      state.ws.send(
        JSON.stringify({
          type: 'dm:send',
          receiverId: target.id,
          content,
          imageData,
          mediaData: imageData,
          mediaType: media ? media.type : null,
          mediaName: media ? media.name : null,
          replyToId,
          clientTempId,
        })
      );
    } else {
      state.ws.send(
        JSON.stringify({
          type: 'group:send',
          groupId: target.id,
          content,
          imageData,
          mediaData: imageData,
          mediaType: media ? media.type : null,
          mediaName: media ? media.name : null,
          replyToId,
          clientTempId,
        })
      );
    }
  } else {
    // Automatic REST fallback if WebSocket is connecting or blocked by proxy
    try {
      const endpoint =
        target.type === 'dm'
          ? `/api/messages/dm/${target.id}`
          : `/api/messages/group/${target.id}`;
      const { message } = await api(endpoint, {
        method: 'POST',
        body: JSON.stringify({ content, imageData, mediaData: imageData, mediaType: media ? media.type : null, mediaName: media ? media.name : null, replyToId }),
      });
      appendOrUpdateMessage(message, clientTempId);
      renderChatList();
    } catch (err) {
      state.messages = state.messages.filter((m) => m.clientTempId !== clientTempId);
      renderMessages();
      alert(err.message || 'Message could not be sent. Please check your connection and try again.');
    }
  }
});

// ---------- Emoji Picker ----------
EMOJIS.forEach((em) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'emoji-item';
  btn.textContent = em;
  btn.addEventListener('click', () => {
    messageInput.value += em;
    messageInput.focus();
    emojiPopover.classList.add('hidden');
  });
  emojiPopover.appendChild(btn);
});

emojiBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  emojiPopover.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
  if (!emojiPopover.contains(e.target) && e.target !== emojiBtn) {
    emojiPopover.classList.add('hidden');
  }
});

// ---------- Group Modal ----------
document.getElementById('new-group-btn').addEventListener('click', () => {
  groupNameInput.value = '';
  groupError.classList.add('hidden');
  groupFriendsList.innerHTML = '';

  if (state.friends.length === 0) {
    const msg = document.createElement('div');
    msg.className = 'chat-list-empty';
    msg.textContent = 'Ask other devotees to register first so you can add them to a group.';
    groupFriendsList.appendChild(msg);
  } else {
    for (const f of state.friends) {
      const label = document.createElement('label');
      label.className = 'friend-check-row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = String(f.id);
      const name = document.createElement('span');
      name.textContent = f.username;
      label.append(cb, name);
      groupFriendsList.appendChild(label);
    }
  }
  groupModal.classList.remove('hidden');
});

function closeGroupModal() {
  groupModal.classList.add('hidden');
}

document.getElementById('group-modal-close').addEventListener('click', closeGroupModal);
document.getElementById('group-cancel').addEventListener('click', closeGroupModal);

groupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  groupError.classList.add('hidden');
  const name = groupNameInput.value.trim();
  const memberIds = Array.from(
    groupFriendsList.querySelectorAll('input[type="checkbox"]:checked')
  ).map((cb) => Number(cb.value));

  try {
    const { group } = await api('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name, memberIds }),
    });
    if (!state.groups.some((g) => g.id === group.id)) state.groups.unshift(group);
    closeGroupModal();
    await openChat('group', group.id);
  } catch (err) {
    groupError.textContent = err.message;
    groupError.classList.remove('hidden');
  }
});

// ---------- Profile Settings Modal (DP & Bio) ----------
function openProfileSettings() {
  state.draftAvatarData = undefined;
  bioInput.value = state.me?.bio || '';
  setAvatarContent(dpSettingsPreview, state.me?.username, state.me?.avatar_color, state.me?.avatar_data);
  bioModal.classList.remove('hidden');
}

document.getElementById('profile-btn').addEventListener('click', openProfileSettings);
document.getElementById('nav-settings').addEventListener('click', openProfileSettings);

dpPhotoInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const compressed = await compressImageFile(file, 360);
  state.draftAvatarData = compressed;
  setAvatarContent(dpSettingsPreview, state.me?.username, state.me?.avatar_color, compressed);
  e.target.value = '';
});

dpRemoveBtn.addEventListener('click', () => {
  state.draftAvatarData = null;
  setAvatarContent(dpSettingsPreview, state.me?.username, state.me?.avatar_color, null);
});

function closeBioModal() {
  bioModal.classList.add('hidden');
}

document.getElementById('bio-modal-close').addEventListener('click', closeBioModal);
document.getElementById('bio-cancel').addEventListener('click', closeBioModal);

bioForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = { bio: bioInput.value };
  if (state.draftAvatarData !== undefined) {
    payload.avatar_data = state.draftAvatarData;
  }
  const { user } = await api('/api/me', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  state.me = user;
  renderMe();
  renderStoriesStrips();
  renderStatusWorkspaceList();
  closeBioModal();
});


// ---------- Admin Panel (only for the ADMIN_USERNAME account) ----------
function adminDate(ts) {
  const d = new Date(Number(ts));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

function adminShowError(err, fallback) {
  adminError.textContent = err?.message || fallback;
  adminError.classList.remove('hidden');
}

async function loadAdminPanel() {
  adminError.classList.add('hidden');
  adminStatsEl.innerHTML = '<div class="chat-list-empty">Loading dashboard...</div>';
  adminReportsList.innerHTML = '<div class="chat-list-empty">Loading reports...</div>';
  adminUsersList.innerHTML = '<div class="chat-list-empty">Loading users...</div>';
  adminPostsList.innerHTML = '<div class="chat-list-empty">Loading posts...</div>';
  adminStoriesList.innerHTML = '<div class="chat-list-empty">Loading stories...</div>';
  try {
    const [statsData, announcementData, reportsData, usersData, postsData, storiesData] =
      await Promise.all([
        api('/api/admin/stats'),
        api('/api/announcement'),
        api('/api/admin/reports'),
        api('/api/admin/users'),
        api('/api/admin/posts'),
        api('/api/admin/stories'),
      ]);
    renderAdminStats(statsData.stats || {});
    if (adminAnnouncementInput) {
      adminAnnouncementInput.value = announcementData.announcement || '';
    }
    renderAdminReports(reportsData.reports || []);
    renderAdminUsers(usersData.users || []);
    renderAdminPosts(postsData.posts || []);
    renderAdminStories(storiesData.stories || []);
  } catch (err) {
    adminShowError(err, 'Could not load admin data.');
    adminStatsEl.innerHTML = '';
    adminReportsList.innerHTML = '';
    adminUsersList.innerHTML = '';
    adminPostsList.innerHTML = '';
    adminStoriesList.innerHTML = '';
  }
}

function renderAdminStats(stats) {
  adminStatsEl.innerHTML = '';
  const items = [
    ['Users', stats.total_users],
    ['Messages', stats.total_messages],
    ['Groups', stats.total_groups],
    ['Posts', stats.total_posts],
    ['Active stories', stats.active_stories],
    ['Reports', stats.total_reports],
    ['New users (7 days)', stats.new_users_last_7_days],
    ['Banned users', stats.banned_users],
  ];
  for (const [label, value] of items) {
    const card = document.createElement('div');
    card.className = 'admin-stat';
    const valueEl = document.createElement('span');
    valueEl.className = 'admin-stat-value';
    valueEl.textContent = String(Number(value) || 0);
    const labelEl = document.createElement('span');
    labelEl.className = 'admin-stat-label';
    labelEl.textContent = label;
    card.append(valueEl, labelEl);
    adminStatsEl.appendChild(card);
  }
}

function renderAdminPosts(posts) {
  adminPostsList.innerHTML = '';
  if (!posts.length) {
    adminPostsList.innerHTML = '<div class="chat-list-empty">No posts yet.</div>';
    return;
  }
  for (const post of posts) {
    const row = document.createElement('div');
    row.className = 'admin-row';
    row.innerHTML = `
      <div class="admin-row-main">
        <strong>${escapeHtml(post.author_username)}</strong>
        <span class="admin-row-sub">Post #${escapeHtml(post.id)} • ${escapeHtml(adminDate(post.created_at))}${post.has_media ? ' • 📷 Photo' : ''}</span>
        <span class="admin-row-reason">${escapeHtml(post.caption || '(no caption)')}</span>
      </div>`;
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-secondary btn-sm admin-delete-btn';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm(`Delete this post by "${post.author_username}"? This cannot be undone.`)) return;
      delBtn.disabled = true;
      try {
        await api(`/api/admin/posts/${post.id}`, { method: 'DELETE' });
        await loadAdminPanel();
        loadPosts();
      } catch (err) {
        adminShowError(err, 'Could not delete post.');
        delBtn.disabled = false;
      }
    });
    row.appendChild(delBtn);
    adminPostsList.appendChild(row);
  }
}

function renderAdminStories(stories) {
  adminStoriesList.innerHTML = '';
  if (!stories.length) {
    adminStoriesList.innerHTML = '<div class="chat-list-empty">No active stories.</div>';
    return;
  }
  for (const story of stories) {
    const row = document.createElement('div');
    row.className = 'admin-row';
    const mediaNote = story.has_media
      ? ` • ${escapeHtml(mediaLabel({ media_type: story.media_type, media_name: story.media_name }) || 'Media')}`
      : '';
    row.innerHTML = `
      <div class="admin-row-main">
        <strong>${escapeHtml(story.author_username)}</strong>
        <span class="admin-row-sub">Story #${escapeHtml(story.id)} • ${escapeHtml(adminDate(story.created_at))}${mediaNote}</span>
        <span class="admin-row-reason">${escapeHtml(story.text || '(no text)')}</span>
      </div>`;
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-secondary btn-sm admin-delete-btn';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm(`Delete this story by "${story.author_username}"? This cannot be undone.`)) return;
      delBtn.disabled = true;
      try {
        await api(`/api/admin/stories/${story.id}`, { method: 'DELETE' });
        await loadAdminPanel();
        loadStories();
      } catch (err) {
        adminShowError(err, 'Could not delete story.');
        delBtn.disabled = false;
      }
    });
    row.appendChild(delBtn);
    adminStoriesList.appendChild(row);
  }
}

function renderAdminReports(reports) {
  adminReportsList.innerHTML = '';
  if (!reports.length) {
    adminReportsList.innerHTML = '<div class="chat-list-empty">No reports. All good. 🙏</div>';
    return;
  }
  for (const r of reports) {
    const row = document.createElement('div');
    row.className = 'admin-row';
    row.innerHTML = `
      <div class="admin-row-main">
        <strong>${escapeHtml(r.reporter_username)}</strong>
        <span class="admin-row-sub">reported ${escapeHtml(r.target_type)} #${escapeHtml(r.target_id)} • ${escapeHtml(adminDate(r.created_at))}</span>
        <span class="admin-row-reason">${escapeHtml(r.reason)}</span>
      </div>`;
    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'btn-secondary btn-sm';
    dismissBtn.textContent = 'Dismiss';
    dismissBtn.addEventListener('click', async () => {
      dismissBtn.disabled = true;
      try {
        await api(`/api/admin/reports/${r.id}`, { method: 'DELETE' });
        await loadAdminPanel();
      } catch (err) {
        adminShowError(err, 'Could not dismiss report.');
        dismissBtn.disabled = false;
      }
    });
    row.appendChild(dismissBtn);
    adminReportsList.appendChild(row);
  }
}

function renderAdminUsers(users) {
  adminUsersList.innerHTML = '';
  if (!users.length) {
    adminUsersList.innerHTML = '<div class="chat-list-empty">No users yet.</div>';
    return;
  }
  for (const u of users) {
    const row = document.createElement('div');
    row.className = 'admin-row';
    const isSelf = state.me && u.id === state.me.id;
    row.innerHTML = `
      <div class="admin-row-main">
        <strong>${escapeHtml(u.username)}${u.is_admin ? ' 🛡️ Admin' : ''}${isSelf ? ' (You)' : ''}${u.is_banned ? '<span class="admin-banned-badge">Banned</span>' : ''}</strong>
        <span class="admin-row-sub">Joined ${escapeHtml(adminDate(u.created_at))} • ${escapeHtml(u.message_count)} messages • ${escapeHtml(u.post_count)} posts</span>
      </div>`;
    if (!isSelf && !u.is_admin) {
      const actions = document.createElement('div');
      actions.className = 'admin-row-actions';
      const banBtn = document.createElement('button');
      banBtn.type = 'button';
      banBtn.className = u.is_banned ? 'btn-secondary btn-sm' : 'btn-secondary btn-sm admin-ban-btn';
      banBtn.textContent = u.is_banned ? 'Unban' : 'Ban';
      banBtn.addEventListener('click', async () => {
        const action = u.is_banned ? 'unban' : 'ban';
        const warning = u.is_banned
          ? `Unban "${u.username}"? They will be able to sign in again.`
          : `Ban "${u.username}"? They will be signed out everywhere and cannot sign in until you unban them.`;
        if (!window.confirm(warning)) return;
        banBtn.disabled = true;
        try {
          await api(`/api/admin/users/${u.id}/${action}`, { method: 'POST' });
          adminError.classList.add('hidden');
          await loadAdminPanel();
          loadChats();
        } catch (err) {
          adminShowError(err, `Could not ${action} user.`);
          banBtn.disabled = false;
        }
      });
      actions.appendChild(banBtn);
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn-secondary btn-sm';
      resetBtn.textContent = 'Reset password';
      resetBtn.addEventListener('click', async () => {
        const temp = window.prompt(`Set a new temporary password for "${u.username}" (minimum 8 characters). Their old password will stop working and they will be signed out everywhere.`);
        if (temp === null) return;
        if (temp.length < 8) {
          adminError.textContent = 'Password must be at least 8 characters.';
          adminError.classList.remove('hidden');
          return;
        }
        if (!window.confirm(`Reset password for "${u.username}" now?`)) return;
        resetBtn.disabled = true;
        try {
          await api(`/api/admin/users/${u.id}/reset-password`, {
            method: 'POST',
            body: JSON.stringify({ password: temp }),
          });
          adminError.classList.add('hidden');
          alert(`Password reset for "${u.username}". Give them the new temporary password.`);
        } catch (err) {
          adminError.textContent = err.message || 'Could not reset password.';
          adminError.classList.remove('hidden');
        } finally {
          resetBtn.disabled = false;
        }
      });
      actions.appendChild(resetBtn);
      const genBtn = document.createElement('button');
      genBtn.type = 'button';
      genBtn.className = 'btn-secondary btn-sm';
      genBtn.textContent = 'Generate temp password';
      genBtn.addEventListener('click', async () => {
        if (!window.confirm(`Generate a new temporary password for "${u.username}"? Their old password will stop working and they will be signed out everywhere.`)) return;
        genBtn.disabled = true;
        try {
          const data = await api(`/api/admin/users/${u.id}/generate-temp-password`, { method: 'POST' });
          adminError.classList.add('hidden');
          window.prompt(
            `Temporary password for "${u.username}". Copy it and give it to them. It is shown only this once:`,
            data.temporary_password || ''
          );
        } catch (err) {
          adminError.textContent = err.message || 'Could not generate temporary password.';
          adminError.classList.remove('hidden');
        } finally {
          genBtn.disabled = false;
        }
      });
      actions.appendChild(genBtn);
      row.appendChild(actions);
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-secondary btn-sm admin-delete-btn';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        if (!window.confirm(`Delete account "${u.username}"? Their messages, posts and stories will also be deleted. This cannot be undone.`)) return;
        delBtn.disabled = true;
        try {
          await api(`/api/admin/users/${u.id}`, { method: 'DELETE' });
          await loadAdminPanel();
          loadChats();
        } catch (err) {
          adminError.textContent = err.message || 'Could not delete user.';
          adminError.classList.remove('hidden');
          delBtn.disabled = false;
        }
      });
      actions.appendChild(delBtn);
    }
    adminUsersList.appendChild(row);
  }
}

if (adminAnnouncementPublishBtn) {
  adminAnnouncementPublishBtn.addEventListener('click', async () => {
    const text = adminAnnouncementInput.value.trim();
    if (!text) {
      adminShowError(new Error('Write an announcement first.'), 'Write an announcement first.');
      return;
    }
    adminAnnouncementPublishBtn.disabled = true;
    try {
      const data = await api('/api/admin/announcement', {
        method: 'PUT',
        body: JSON.stringify({ text }),
      });
      adminError.classList.add('hidden');
      localStorage.removeItem('fc_announcement_dismissed');
      showAnnouncement(data.announcement || null);
      alert('Announcement published for all devotees.');
    } catch (err) {
      adminShowError(err, 'Could not publish announcement.');
    } finally {
      adminAnnouncementPublishBtn.disabled = false;
    }
  });
}
if (adminAnnouncementClearBtn) {
  adminAnnouncementClearBtn.addEventListener('click', async () => {
    if (!window.confirm('Clear the announcement for everyone?')) return;
    adminAnnouncementClearBtn.disabled = true;
    try {
      await api('/api/admin/announcement', { method: 'DELETE' });
      adminError.classList.add('hidden');
      adminAnnouncementInput.value = '';
      showAnnouncement(null);
    } catch (err) {
      adminShowError(err, 'Could not clear announcement.');
    } finally {
      adminAnnouncementClearBtn.disabled = false;
    }
  });
}

function openAdminPanel() {
  if (!state.me?.is_admin) return;
  adminModal.classList.remove('hidden');
  loadAdminPanel();
}

function closeAdminPanel() {
  adminModal.classList.add('hidden');
}

if (navAdminBtn) navAdminBtn.addEventListener('click', openAdminPanel);
document.getElementById('admin-modal-close').addEventListener('click', closeAdminPanel);
adminModal.addEventListener('click', (e) => {
  if (e.target === adminModal) closeAdminPanel();
});

// ---------- Logout ----------
document.getElementById('logout-btn').addEventListener('click', async () => {
  try {
    await api('/api/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  localStorage.removeItem('fc_token');
  state.token = '';
  state.me = null;
  state.activeChat = null;
  showAuth();
});

boot();

// ---------- Smooth Stardust Particle Cursor (Hides PC Cursor) ----------
(function initCursorTransition() {
  const glow = document.getElementById('cursor-glow');
  const dot = document.getElementById('cursor-dot');
  const canvas = document.getElementById('cursor-canvas');
  if (!glow || !dot || !canvas || !window.matchMedia('(pointer: fine)').matches) return;

  const ctx = canvas.getContext('2d');
  let w = (canvas.width = window.innerWidth);
  let h = (canvas.height = window.innerHeight);
  window.addEventListener('resize', () => {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  const COLORS = ['#818cf8', '#ec4899', '#fbbf24', '#38bdf8', '#a855f7'];
  const particles = [];
  const ripples = [];

  let mx = -100;
  let my = -100;
  let gx = -100;
  let gy = -100;
  let lastSpawnX = -100;
  let lastSpawnY = -100;

  function spawnParticle(x, y, speed = 1.4, size = 3.2) {
    const angle = Math.random() * Math.PI * 2;
    const vel = (0.3 + Math.random() * 1.1) * speed;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * vel,
      vy: Math.sin(angle) * vel - 0.35,
      size: size * (0.6 + Math.random() * 0.8),
      alpha: 1,
      decay: 0.022 + Math.random() * 0.02,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
    });
    if (particles.length > 140) particles.shift();
  }

  document.addEventListener('mousemove', (e) => {
    mx = e.clientX;
    my = e.clientY;
    dot.style.left = `${mx}px`;
    dot.style.top = `${my}px`;
    const isInteractive = Boolean(
      e.target.closest('button, a, input, textarea, select, label, .chat-item, .post-card')
    );
    glow.classList.toggle('hovering', isInteractive);

    const dist = Math.hypot(mx - lastSpawnX, my - lastSpawnY);
    if (dist > 6) {
      lastSpawnX = mx;
      lastSpawnY = my;
      spawnParticle(mx, my, 1.1, 3);
      if (dist > 22) spawnParticle(mx, my, 1.4, 2.4);
    }
  });

  document.addEventListener('mousedown', (e) => {
    glow.classList.add('clicking');
    ripples.push({ x: e.clientX, y: e.clientY, r: 4, alpha: 0.9 });
    for (let i = 0; i < 14; i += 1) {
      spawnParticle(e.clientX, e.clientY, 2.8, 3.8);
    }
  });

  document.addEventListener('mouseup', () => {
    glow.classList.remove('clicking');
  });

  function loop() {
    gx += (mx - gx) * 0.2;
    gy += (my - gy) * 0.2;
    glow.style.left = `${gx}px`;
    glow.style.top = `${gy}px`;

    ctx.clearRect(0, 0, w, h);

    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      const rp = ripples[i];
      rp.r += 2.6;
      rp.alpha -= 0.035;
      if (rp.alpha <= 0) {
        ripples.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(251, 191, 36, ${rp.alpha})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= p.decay;
      p.size *= 0.975;
      if (p.alpha <= 0 || p.size <= 0.3) {
        particles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.shadowBlur = 10;
      ctx.shadowColor = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();

// ---------- Live Interactive Constellation Background ----------
(function initBackgroundConstellation() {
  const bgCanvas = document.getElementById('bg-canvas');
  if (!bgCanvas) return;
  const ctx = bgCanvas.getContext('2d');

  let bw = (bgCanvas.width = window.innerWidth);
  let bh = (bgCanvas.height = window.innerHeight);
  window.addEventListener('resize', () => {
    bw = bgCanvas.width = window.innerWidth;
    bh = bgCanvas.height = window.innerHeight;
  });

  const NODE_COLORS = ['#818cf8', '#ec4899', '#fbbf24', '#38bdf8'];
  const COUNT = 65;
  const nodes = Array.from({ length: COUNT }, () => ({
    x: Math.random() * bw,
    y: Math.random() * bh,
    vx: (Math.random() - 0.5) * 0.5,
    vy: (Math.random() - 0.5) * 0.5,
    r: 2.0 + Math.random() * 2.2,
    color: NODE_COLORS[Math.floor(Math.random() * NODE_COLORS.length)],
  }));

  let mouseX = -999;
  let mouseY = -999;
  document.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
  });

  function draw() {
    ctx.clearRect(0, 0, bw, bh);

    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i];
      a.x += a.vx;
      a.y += a.vy;
      if (a.x < 0 || a.x > bw) a.vx *= -1;
      if (a.y < 0 || a.y > bh) a.vy *= -1;

      // Subtle mouse attraction
      const mdx = mouseX - a.x;
      const mdy = mouseY - a.y;
      const mdist = Math.hypot(mdx, mdy);
      if (mdist < 210 && mdist > 1) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(mouseX, mouseY);
        ctx.strokeStyle = `rgba(236, 72, 153, ${(1 - mdist / 210) * 0.65})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < 150) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(129, 140, 248, ${(1 - dist / 150) * 0.42})`;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }

      ctx.beginPath();
      ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
      ctx.fillStyle = a.color;
      ctx.shadowBlur = 8;
      ctx.shadowColor = a.color;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
})();
