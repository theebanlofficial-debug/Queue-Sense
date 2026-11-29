import { requireAdmin } from './admin.js';
import { CATEGORIES } from '../constants.js';
import { icon, money, escapeHtml, toast, setButtonLoading } from '../ui.js';

const form = document.getElementById('foodForm');
const mode = form.dataset.mode;
const isEdit = mode === 'edit';

const nameInput = document.getElementById('foodName');
const categoryInput = document.getElementById('foodCategory');
const priceInput = document.getElementById('foodPrice');
const descInput = document.getElementById('foodDescription');
const vegSwitch = document.getElementById('foodVeg');
const vegLabel = document.getElementById('foodVegLabel');
const availableSwitch = document.getElementById('foodAvailable');
const availableLabel = document.getElementById('foodAvailableLabel');
const fileInput = document.getElementById('foodImage');
const uploadZone = document.getElementById('uploadZone');
const imageChip = document.getElementById('imageChip');
const imageChipName = document.getElementById('imageChipName');
const removeImageBtn = document.getElementById('removeImage');
const imageError = document.getElementById('imageError');
const alertHost = document.getElementById('foodAlert');
const submitBtn = document.getElementById('foodSubmit');
const descCount = document.getElementById('descCount');

const previewImage = document.getElementById('previewImage');
const previewDiet = document.getElementById('previewDiet');
const previewStatus = document.getElementById('previewStatus');
const previewCategory = document.getElementById('previewCategory');
const previewName = document.getElementById('previewName');
const previewDesc = document.getElementById('previewDesc');
const previewPrice = document.getElementById('previewPrice');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];

let supabase = null;
let itemId = null;
let isVeg = true;
let isAvailable = true;
let selectedFile = null;
let objectUrl = null;
let currentImageUrl = null;
let currentStoragePath = null;
let removeExistingImage = false;

seedCategories();
bindSwitches();
bindUploader();
bindPreviewInputs();
init();

async function init() {
  const ctx = await requireAdmin();
  if (!ctx) return;
  supabase = ctx.sb;

  if (!isEdit) {
    updatePreview();
    return;
  }

  itemId = new URLSearchParams(window.location.search).get('id');
  if (!itemId) {
    showAlert('error', 'No item selected', 'Open this page from the menu list so the item can be loaded.');
    return;
  }

  showAlert('info', 'Loading item…', 'Fetching the saved menu item.');

  const { data, error } = await supabase.from('menu_items').select('*').eq('id', itemId).maybeSingle();

  if (error || !data) {
    console.error('[food-form]', error);
    showAlert('error', 'Could not load this item', error?.message || 'The item may have been deleted. Return to the menu list.');
    return;
  }

  alertHost.innerHTML = '';
  nameInput.value = data.name || '';
  categoryInput.value = data.category || '';
  priceInput.value = data.price ?? '';
  descInput.value = data.description || '';
  descCount.textContent = String(descInput.value.length);

  isVeg = Boolean(data.is_veg);
  isAvailable = Boolean(data.is_available);
  paintSwitches();

  currentImageUrl = data.image_url || null;
  currentStoragePath = currentImageUrl ? storagePathFromUrl(currentImageUrl) : null;
  if (currentImageUrl) {
    imageChip.style.display = 'flex';
    imageChipName.textContent = 'Current photo from Supabase Storage';
  }

  submitBtn.disabled = false;
  updatePreview();
}

function seedCategories() {
  const datalist = document.getElementById('categoryOptions');
  datalist.innerHTML = CATEGORIES.map((category) => `<option value="${escapeHtml(category)}"></option>`).join('');
}

function bindSwitches() {
  vegSwitch.addEventListener('click', () => {
    isVeg = !isVeg;
    paintSwitches();
    updatePreview();
  });
  availableSwitch.addEventListener('click', () => {
    isAvailable = !isAvailable;
    paintSwitches();
    updatePreview();
  });
}

function paintSwitches() {
  vegSwitch.classList.toggle('on', isVeg);
  vegSwitch.setAttribute('aria-checked', String(isVeg));
  vegLabel.textContent = isVeg ? 'Vegetarian' : 'Non-vegetarian';

  availableSwitch.classList.toggle('on', isAvailable);
  availableSwitch.setAttribute('aria-checked', String(isAvailable));
  availableLabel.textContent = isAvailable ? 'Available for ordering' : 'Paused';
}

function bindPreviewInputs() {
  const errorMap = new Map([
    [nameInput, 'nameError'],
    [categoryInput, 'categoryError'],
    [priceInput, 'priceError']
  ]);

  [nameInput, categoryInput, priceInput, descInput].forEach((input) => {
    input.addEventListener('input', () => {
      input.classList.remove('invalid');
      const errorId = errorMap.get(input);
      if (errorId) document.getElementById(errorId).textContent = '';
      if (input === descInput) descCount.textContent = String(input.value.length);
      updatePreview();
    });
  });
}

function bindUploader() {
  uploadZone.addEventListener('click', () => fileInput.click());
  uploadZone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  });

  uploadZone.addEventListener('dragover', (event) => {
    event.preventDefault();
    uploadZone.classList.add('dragover');
  });
  uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
  uploadZone.addEventListener('drop', (event) => {
    event.preventDefault();
    uploadZone.classList.remove('dragover');
    const file = event.dataTransfer?.files?.[0];
    if (file) acceptFile(file);
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) acceptFile(file);
  });

  removeImageBtn.addEventListener('click', () => {
    imageError.textContent = '';
    const hadNewFile = Boolean(selectedFile);

    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
    selectedFile = null;
    fileInput.value = '';

    if (hadNewFile && currentImageUrl && !removeExistingImage) {
      imageChip.style.display = 'flex';
      imageChipName.textContent = 'Current photo from Supabase Storage';
    } else {
      removeExistingImage = true;
      imageChip.style.display = 'none';
    }
    updatePreview();
  });
}

function acceptFile(file) {
  imageError.textContent = '';
  fileInput.classList.remove('invalid');

  if (!ALLOWED_TYPES.includes(file.type)) {
    imageError.textContent = 'Use a JPEG, PNG, WebP or AVIF image.';
    fileInput.value = '';
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    imageError.textContent = 'That image is larger than 5 MB. Please compress it first.';
    fileInput.value = '';
    return;
  }

  if (objectUrl) URL.revokeObjectURL(objectUrl);
  selectedFile = file;
  removeExistingImage = false;
  objectUrl = URL.createObjectURL(file);

  imageChip.style.display = 'flex';
  imageChipName.textContent = file.name;
  updatePreview();
}

function updatePreview() {
  const name = nameInput.value.trim();
  const category = categoryInput.value.trim();
  const description = descInput.value.trim();
  const price = Number(priceInput.value);

  const imageSource = objectUrl || (!removeExistingImage ? currentImageUrl : null);

  if (imageSource) {
    previewImage.src = imageSource;
    previewImage.style.display = 'block';
  } else {
    previewImage.removeAttribute('src');
    previewImage.style.display = 'none';
  }

  previewDiet.classList.toggle('nonveg', !isVeg);
  previewDiet.setAttribute('aria-label', isVeg ? 'Vegetarian' : 'Non-vegetarian');
  previewDiet.title = isVeg ? 'Vegetarian' : 'Non-vegetarian';

  previewStatus.textContent = isAvailable ? 'Available' : 'Sold out';
  previewStatus.classList.toggle('unavailable', !isAvailable);

  previewCategory.textContent = category || 'Menu';
  previewName.textContent = name || 'Your dish name';
  previewDesc.textContent = description || 'The description you write here appears on the menu card.';
  previewPrice.innerHTML = `${money(price)}<small>incl. GST</small>`;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearErrors();

  const name = nameInput.value.trim();
  const category = categoryInput.value.trim();
  const price = Number(priceInput.value);
  const description = descInput.value.trim();

  let valid = true;
  if (name.length < 2 || name.length > 80) {
    setFieldError(nameInput, 'nameError', 'Enter a dish name between 2 and 80 characters.');
    valid = false;
  }
  if (category.length < 2 || category.length > 40) {
    setFieldError(categoryInput, 'categoryError', 'Enter a category between 2 and 40 characters.');
    valid = false;
  }
  if (!Number.isFinite(price) || price <= 0 || price > 100000) {
    setFieldError(priceInput, 'priceError', 'Enter a price between ₹1 and ₹1,00,000.');
    valid = false;
  }
  if (isEdit && !itemId) {
    showAlert('error', 'No item selected', 'Open this page from the menu list.');
    valid = false;
  }
  if (!valid) return;

  if (!supabase) {
    showAlert('error', 'Not connected', 'Supabase is not configured.');
    return;
  }

  setButtonLoading(submitBtn, true, selectedFile ? 'Uploading photo…' : 'Saving…');

  let uploadedPath = null;

  try {
    const payload = {
      name,
      description,
      price: Math.round(price * 100) / 100,
      category,
      is_veg: isVeg,
      is_available: isAvailable
    };

    if (selectedFile) {
      const ext = extensionFor(selectedFile);
      const path = `${new Date().toISOString().slice(0, 10)}/${randomId()}.${ext}`;

      const { error: uploadError } = await supabase.storage.from('food-images').upload(path, selectedFile, {
        contentType: selectedFile.type,
        cacheControl: '31536000',
        upsert: false
      });

      if (uploadError) throw new Error(uploadError.message || 'Photo upload failed.');

      uploadedPath = path;
      const { data: urlData } = supabase.storage.from('food-images').getPublicUrl(path);
      payload.image_url = urlData.publicUrl;
    } else if (removeExistingImage) {
      payload.image_url = null;
    } else if (!isEdit) {
      payload.image_url = null;
    }

    let saveError;
    if (isEdit) {
      const { error } = await supabase.from('menu_items').update(payload).eq('id', itemId);
      saveError = error;
    } else {
      const { error } = await supabase.from('menu_items').insert(payload);
      saveError = error;
    }

    if (saveError) throw new Error(saveError.message || 'Could not save the item.');

    if (currentStoragePath && (uploadedPath || removeExistingImage)) {
      const { error: removeError } = await supabase.storage.from('food-images').remove([currentStoragePath]);
      if (removeError) console.warn('[food-form] old image not removed', removeError);
    }

    toast(isEdit ? 'Menu item updated' : `${name} added to the menu`, 'success');
    setTimeout(() => window.location.replace('menu.html'), 650);
  } catch (error) {
    console.error('[food-form]', error);
    if (uploadedPath) {
      await supabase.storage.from('food-images').remove([uploadedPath]).catch(() => {});
    }
    showAlert('error', 'Could not save the dish', error.message || 'Please try again.');
    setButtonLoading(submitBtn, false);
  }
});

function clearErrors() {
  ['nameError', 'categoryError', 'priceError', 'descError', 'imageError'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = '';
  });
  [nameInput, categoryInput, priceInput, descInput, fileInput].forEach((input) => input.classList.remove('invalid'));
  alertHost.innerHTML = '';
}

function setFieldError(input, errorId, message) {
  input.classList.add('invalid');
  const el = document.getElementById(errorId);
  if (el) el.textContent = message;
}

function showAlert(type, title, message) {
  alertHost.innerHTML = `
    <div class="alert alert-${type}">
      ${icon(type === 'error' ? 'alert' : type === 'info' ? 'info' : 'checkCircle', 18)}
      <div><strong>${escapeHtml(title)}</strong><div style="margin-top:2px">${escapeHtml(message)}</div></div>
    </div>`;
}

function extensionFor(file) {
  const byType = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };
  if (byType[file.type]) return byType[file.type];
  const fromName = file.name.split('.').pop()?.toLowerCase();
  return fromName && /^[a-z0-9]{2,5}$/.test(fromName) ? fromName : 'jpg';
}

function randomId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function storagePathFromUrl(url) {
  try {
    const marker = '/storage/v1/object/public/food-images/';
    const pathname = new URL(url).pathname;
    const index = pathname.indexOf(marker);
    if (index === -1) return null;
    return decodeURIComponent(pathname.slice(index + marker.length));
  } catch {
    return null;
  }
}

window.addEventListener('beforeunload', () => {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
});