import { getSupabase, loadConfig } from '../supabase.js';
import { hydrateIcons, icon, escapeHtml, setButtonLoading } from '../ui.js';

hydrateIcons();

const form = document.getElementById('loginForm');
const emailInput = document.getElementById('adminEmail');
const passwordInput = document.getElementById('adminPassword');
const emailError = document.getElementById('emailError');
const passwordError = document.getElementById('passwordError');
const alertHost = document.getElementById('loginAlert');
const submitBtn = document.getElementById('loginButton');
const togglePassword = document.getElementById('togglePassword');

let supabase = null;

boot();

async function boot() {
  const params = new URLSearchParams(window.location.search);

  try {
    const config = await loadConfig();
    if (!config.configured) {
      throw new Error('Supabase credentials are missing. Add them to .env.local and restart the dev server.');
    }

    supabase = await getSupabase();

    const {
      data: { session }
    } = await supabase.auth.getSession();

    if (session) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, name')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profile?.role === 'admin') {
        window.location.replace('index.html');
        return;
      }
      await supabase.auth.signOut();
    }

    if (params.get('error') === 'forbidden') {
      showAlert(
        'warning',
        'No admin access',
        'That account signed in successfully but does not have the admin role. Promote it in Supabase (see supabase/seed.sql).'
      );
    }
  } catch (error) {
    showAlert('error', 'Admin console is not ready', error.message || 'Configuration could not be loaded.');
    submitBtn.disabled = true;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearInlineErrors();

  const email = emailInput.value.trim();
  const password = passwordInput.value;

  let ok = true;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setError(emailInput, emailError, 'Enter a valid email address.');
    ok = false;
  }
  if (password.length < 6) {
    setError(passwordInput, passwordError, 'Enter your password (at least 6 characters).');
    ok = false;
  }
  if (!ok) return;

  if (!supabase) {
    showAlert('error', 'Admin console is not ready', 'Supabase is not configured. Check your environment variables.');
    return;
  }

  setButtonLoading(submitBtn, true, 'Signing in…');

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      showAlert('error', 'Sign in failed', 'Incorrect email or password. Please try again.');
      return;
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role, name')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileError) throw profileError;

    if (!profile || profile.role !== 'admin') {
      await supabase.auth.signOut();
      showAlert(
        'error',
        'This account is not an admin',
        'Sign-in succeeded, but the profile role is not "admin". Update the profiles table in Supabase and try again.'
      );
      return;
    }

    sessionStorage.setItem('qs_admin_profile_v1', JSON.stringify({ name: profile.name, email }));
    window.location.replace('index.html');
  } catch (error) {
    console.error('[admin-login]', error);
    showAlert('error', 'Something went wrong', error.message || 'Please try again.');
  } finally {
    setButtonLoading(submitBtn, false);
  }
});

emailInput.addEventListener('input', () => {
  emailInput.classList.remove('invalid');
  emailError.textContent = '';
});
passwordInput.addEventListener('input', () => {
  passwordInput.classList.remove('invalid');
  passwordError.textContent = '';
});

togglePassword.addEventListener('click', () => {
  const show = passwordInput.type === 'password';
  passwordInput.type = show ? 'text' : 'password';
  togglePassword.innerHTML = icon(show ? 'eyeOff' : 'eye', 17);
  togglePassword.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});

function setError(input, errorEl, message) {
  input.classList.add('invalid');
  input.setAttribute('aria-invalid', 'true');
  errorEl.textContent = message;
}

function clearInlineErrors() {
  [emailInput, passwordInput].forEach((input) => {
    input.classList.remove('invalid');
    input.removeAttribute('aria-invalid');
  });
  emailError.textContent = '';
  passwordError.textContent = '';
}

function showAlert(type, title, message) {
  alertHost.innerHTML = `
    <div class="alert alert-${type}">
      ${icon(type === 'error' ? 'alert' : 'info', 18)}
      <div><strong>${escapeHtml(title)}</strong><div style="margin-top:2px">${escapeHtml(message)}</div></div>
    </div>`;
}