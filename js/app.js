import { supabase } from "./supabase.js";

const $ = (selector) => document.querySelector(selector);
const state = {
  user: null, profile: null, chats: [], activeChat: null,
  activeMembers: [], messageChannel: null, theme: "dark",
  authMode: "login", selectedGroupUsers: new Map(), toastTimer: null
};

const authScreen = $("#auth-screen");
const appScreen = $("#app-screen");
const chatList = $("#chat-list");
const messageList = $("#message-list");
const peopleDialog = $("#people-dialog");
const groupDialog = $("#group-dialog");
const profileDialog = $("#profile-dialog");

function toast(message, isError = false) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function initials(value = "C") {
  return value.trim().split(/\s+/).slice(0, 2).map(part => part[0] || "").join("").toUpperCase() || "C";
}

function friendlyError(error) {
  const message = error?.message || "Ha ocurrido un error inesperado.";
  if (/duplicate key|unique constraint/i.test(message)) return "Ese nombre de usuario ya está ocupado. Prueba con otro.";
  if (/invalid login credentials/i.test(message)) return "El correo o la contraseña no son correctos.";
  if (/email not confirmed/i.test(message)) return "Primero confirma tu correo electrónico.";
  if (/row-level security|permission denied/i.test(message)) return "Supabase bloqueó esta acción. Revisa las políticas RLS de Chatly.";
  return message;
}

function setBusy(button, busy, text) {
  if (!button) return;
  button.disabled = busy;
  if (busy) {
    button.dataset.previousText = button.innerHTML;
    button.textContent = text || "Un momento...";
  } else if (button.dataset.previousText) {
    button.innerHTML = button.dataset.previousText;
    delete button.dataset.previousText;
  }
}

function showApp() {
  authScreen.classList.add("hidden");
  appScreen.classList.remove("hidden");
  $("#self-name").textContent = state.profile.display_name;
  $("#self-handle").textContent = "@" + state.profile.username;
  $("#self-avatar").textContent = initials(state.profile.display_name);
}

function showAuth() {
  appScreen.classList.add("hidden");
  authScreen.classList.remove("hidden");
}

function setAuthMode(mode) {
  state.authMode = mode;
  const register = mode === "register";
  $("#tab-login").classList.toggle("active", !register);
  $("#tab-register").classList.toggle("active", register);
  $("#name-field").classList.toggle("hidden", !register);
  $("#auth-title").textContent = register ? "Crea tu espacio." : "Conecta con los tuyos.";
  $("#auth-submit").innerHTML = register ? "Crear cuenta <span>→</span>" : "Iniciar sesión <span>→</span>";
  $("#password").autocomplete = register ? "new-password" : "current-password";
}

function safeText(element, value) {
  element.textContent = value ?? "";
}

async function ensureProfile(user) {
  const { data: existing, error: readError } = await supabase
    .from("chatly_profiles").select("*").eq("user_id", user.id).maybeSingle();
  if (readError) throw readError;
  if (existing) return existing;

  const metadataName = user.user_metadata?.full_name || user.user_metadata?.name || "";
  const emailName = (user.email || "usuario").split("@")[0].replace(/[^a-zA-Z0-9_]/g, "");
  const base = (emailName.length >= 3 ? emailName : "usuario").slice(0, 15);
  const username = base + "_" + user.id.replace(/-/g, "").slice(0, 5);
  const profile = {
    user_id: user.id,
    username,
    display_name: (metadataName || emailName || "Nuevo usuario").slice(0, 60)
  };
  const { data, error } = await supabase.from("chatly_profiles").insert(profile).select().single();
  if (error) throw error;
  return data;
}

async function handleSession(user) {
  if (!user) {
    state.user = null;
    state.profile = null;
    showAuth();
    return;
  }
  state.user = user;
  try {
    state.profile = await ensureProfile(user);
    showApp();
    await loadChats();
  } catch (error) {
    console.error(error);
    toast("No se pudo cargar tu perfil: " + friendlyError(error), true);
  }
}

async function loadChats() {
  const { data: memberships, error } = await supabase
    .from("chatly_chat_members").select("chat_id").eq("user_id", state.user.id);
  if (error) throw error;
  const ids = (memberships || []).map(item => item.chat_id);
  if (!ids.length) {
    state.chats = [];
    renderChatList();
    return;
  }

  const { data: chats, error: chatError } = await supabase
    .from("chatly_chats").select("*").in("id", ids).order("created_at", { ascending: false });
  if (chatError) throw chatError;

  const { data: members, error: memberError } = await supabase
    .from("chatly_chat_members").select("chat_id,user_id").in("chat_id", ids);
  if (memberError) throw memberError;

  const userIds = [...new Set((members || []).map(member => member.user_id))];
  const { data: profiles, error: profileError } = await supabase
    .from("chatly_profiles").select("user_id,username,display_name,avatar_url").in("user_id", userIds);
  if (profileError) throw profileError;

  const profileMap = new Map((profiles || []).map(profile => [profile.user_id, profile]));
  state.chats = (chats || []).map(chat => {
    const chatMembers = (members || []).filter(member => member.chat_id === chat.id);
    const other = chatMembers.find(member => member.user_id !== state.user.id);
    const otherProfile = other ? profileMap.get(other.user_id) : null;
    return {
      ...chat,
      members: chatMembers,
      title: chat.kind === "group" ? (chat.name || "Grupo sin nombre") : (otherProfile?.display_name || otherProfile?.username || "Chat privado"),
      subtitle: chat.kind === "group" ? chatMembers.length + " participantes" : (otherProfile ? "@" + otherProfile.username : "Conversación privada"),
      avatar: chat.kind === "group" ? initials(chat.name || "G") : initials(otherProfile?.display_name || "C")
    };
  });
  renderChatList();
}

function renderChatList() {
  chatList.replaceChildren();
  if (!state.chats.length) {
    const empty = document.createElement("div");
    empty.className = "empty-list";
    empty.textContent = "Aún no tienes conversaciones. Inicia un nuevo mensaje para comenzar.";
    chatList.append(empty);
    return;
  }
  for (const chat of state.chats) {
    const button = document.createElement("button");
    button.className = "chat-item" + (state.activeChat?.id === chat.id ? " active" : "");
    button.type = "button";
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = chat.avatar;
    const copy = document.createElement("span");
    copy.className = "chat-item-copy";
    const title = document.createElement("strong");
    title.textContent = chat.title;
    const subtitle = document.createElement("span");
    subtitle.textContent = chat.subtitle;
    copy.append(title, subtitle);
    button.append(avatar, copy);
    button.addEventListener("click", () => openChat(chat));
    chatList.append(button);
  }
}

function renderMessage(message, profile) {
  const row = document.createElement("article");
  const mine = message.sender_id === state.user.id;
  row.className = "message-row" + (mine ? " mine" : "");
  if (!mine && profile) {
    const author = document.createElement("span");
    author.className = "message-author";
    author.textContent = profile.display_name || profile.username;
    row.append(author);
  }
  const bubble = document.createElement("div");
  bubble.className = "message-bubble";
  bubble.textContent = message.content;
  const time = document.createElement("span");
  time.className = "message-time";
  time.textContent = new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit" }).format(new Date(message.created_at));
  row.append(bubble, time);
  messageList.append(row);
}

async function loadMessages(chat) {
  messageList.replaceChildren();
  const { data: messages, error } = await supabase
    .from("chatly_messages").select("*").eq("chat_id", chat.id)
    .order("created_at", { ascending: true }).limit(150);
  if (error) throw error;

  const memberIds = [...new Set((messages || []).map(message => message.sender_id))];
  const { data: profiles, error: profileError } = await supabase
    .from("chatly_profiles").select("user_id,username,display_name").in("user_id", memberIds.length ? memberIds : [state.user.id]);
  if (profileError) throw profileError;
  const profileMap = new Map((profiles || []).map(profile => [profile.user_id, profile]));

  if (!messages?.length) {
    const empty = document.createElement("div");
    empty.className = "message-empty";
    empty.textContent = "Aquí comienza la conversación.";
    messageList.append(empty);
  } else {
    for (const message of messages) renderMessage(message, profileMap.get(message.sender_id));
  }
  messageList.scrollTop = messageList.scrollHeight;
}

async function openChat(chat) {
  state.activeChat = chat;
  renderChatList();
  $("#welcome-panel").classList.add("hidden");
  $("#chat-panel").classList.remove("hidden");
  $("#active-title").textContent = chat.title;
  $("#active-subtitle").textContent = chat.subtitle;
  $("#active-avatar").textContent = chat.avatar;
  if (state.messageChannel) {
    await supabase.removeChannel(state.messageChannel);
    state.messageChannel = null;
  }
  try {
    await loadMessages(chat);
    state.messageChannel = supabase.channel("chatly-messages-" + chat.id)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "chatly_messages",
        filter: "chat_id=eq." + chat.id
      }, async payload => {
        if (payload.new.sender_id === state.user.id) return;
        const { data: profile } = await supabase.from("chatly_profiles")
          .select("user_id,username,display_name").eq("user_id", payload.new.sender_id).maybeSingle();
        const existingEmpty = messageList.querySelector(".message-empty");
        if (existingEmpty) existingEmpty.remove();
        renderMessage(payload.new, profile);
        messageList.scrollTop = messageList.scrollHeight;
      }).subscribe();
    $("#message-input").focus();
    $("#sidebar").classList.remove("open");
  } catch (error) {
    console.error(error);
    toast("No se pudieron cargar los mensajes: " + friendlyError(error), true);
  }
}

async function sendMessage(event) {
  event.preventDefault();
  if (!state.activeChat) return;
  const input = $("#message-input");
  const content = input.value.trim();
  if (!content) return;
  const submit = $("#message-form").querySelector("button");
  setBusy(submit, true, "Enviando...");
  const { data, error } = await supabase.from("chatly_messages").insert({
    chat_id: state.activeChat.id, sender_id: state.user.id, content
  }).select().single();
  setBusy(submit, false);
  if (error) {
    toast("No se pudo enviar el mensaje: " + friendlyError(error), true);
    return;
  }
  input.value = "";
  const empty = messageList.querySelector(".message-empty");
  if (empty) empty.remove();
  renderMessage(data, state.profile);
  messageList.scrollTop = messageList.scrollHeight;
}

async function searchPeople(query, target, selectedMode = false) {
  target.replaceChildren();
  const clean = query.trim();
  if (clean.length < 3) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "Escribe al menos 3 caracteres para buscar.";
    target.append(p);
    return;
  }
  const { data, error } = await supabase.from("chatly_profiles")
    .select("user_id,username,display_name").neq("user_id", state.user.id)
    .or("username.ilike.%" + clean.replace(/[,().]/g, "") + "%,display_name.ilike.%" + clean.replace(/[,().]/g, "") + "%")
    .limit(15);
  if (error) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = friendlyError(error);
    target.append(p);
    return;
  }
  if (!data?.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No encontramos usuarios con ese nombre.";
    target.append(p);
    return;
  }
  for (const person of data) {
    const selected = state.selectedGroupUsers.has(person.user_id);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "person-result" + (selected ? " selected" : "");
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = initials(person.display_name || person.username);
    const info = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = person.display_name || person.username;
    const handle = document.createElement("small");
    handle.textContent = "@" + person.username;
    info.append(name, handle);
    button.append(avatar, info);
    if (selectedMode) {
      const check = document.createElement("b");
      check.className = "check";
      check.textContent = selected ? "✓" : "+";
      button.append(check);
      button.addEventListener("click", () => {
        if (state.selectedGroupUsers.has(person.user_id)) state.selectedGroupUsers.delete(person.user_id);
        else state.selectedGroupUsers.set(person.user_id, person);
        $("#group-selected-count").textContent = state.selectedGroupUsers.size + " seleccionados";
        searchPeople($("#group-search").value, $("#group-results"), true);
      });
    } else {
      button.addEventListener("click", async () => {
        peopleDialog.close();
        await createDirectChat(person);
      });
    }
    target.append(button);
  }
}

async function createDirectChat(person) {
  try {
    const { data: ownMemberships, error: ownError } = await supabase
      .from("chatly_chat_members").select("chat_id").eq("user_id", state.user.id);
    if (ownError) throw ownError;
    const ids = (ownMemberships || []).map(item => item.chat_id);
    if (ids.length) {
      const { data: directChats, error: directError } = await supabase
        .from("chatly_chats").select("id").eq("kind", "direct").in("id", ids);
      if (directError) throw directError;
      const directIds = (directChats || []).map(chat => chat.id);
      if (directIds.length) {
        const { data: members, error: membersError } = await supabase
          .from("chatly_chat_members").select("chat_id,user_id").in("chat_id", directIds);
        if (membersError) throw membersError;
        const found = directIds.find(id => {
          const people = (members || []).filter(member => member.chat_id === id).map(member => member.user_id);
          return people.length === 2 && people.includes(person.user_id) && people.includes(state.user.id);
        });
        if (found) {
          await loadChats();
          const existing = state.chats.find(chat => chat.id === found);
          if (existing) await openChat(existing);
          return;
        }
      }
    }

    const { data: chat, error } = await supabase.from("chatly_chats")
      .insert({ kind: "direct", created_by: state.user.id }).select().single();
    if (error) throw error;
    const { error: ownerError } = await supabase.from("chatly_chat_members").insert({
      chat_id: chat.id, user_id: state.user.id, role: "owner"
    });
    if (ownerError) throw ownerError;
    const { error: otherError } = await supabase.from("chatly_chat_members").insert({
      chat_id: chat.id, user_id: person.user_id, role: "member"
    });
    if (otherError) throw otherError;
    await loadChats();
    const created = state.chats.find(item => item.id === chat.id);
    if (created) await openChat(created);
    toast("Conversación creada.");
  } catch (error) {
    console.error(error);
    toast("No se pudo crear el chat: " + friendlyError(error), true);
  }
}

async function createGroup() {
  const name = $("#group-name").value.trim();
  const participants = [...state.selectedGroupUsers.keys()];
  if (!name) return toast("Escribe un nombre para el grupo.", true);
  if (!participants.length) return toast("Añade al menos una persona.", true);
  const button = $("#create-group-button");
  setBusy(button, true, "Creando...");
  try {
    const { data: chat, error } = await supabase.from("chatly_chats")
      .insert({ kind: "group", name, created_by: state.user.id }).select().single();
    if (error) throw error;
    const members = [{ chat_id: chat.id, user_id: state.user.id, role: "owner" },
      ...participants.map(user_id => ({ chat_id: chat.id, user_id, role: "member" }))];
    const { error: memberError } = await supabase.from("chatly_chat_members").insert(members);
    if (memberError) throw memberError;
    groupDialog.close();
    state.selectedGroupUsers.clear();
    $("#group-name").value = "";
    $("#group-search").value = "";
    $("#group-selected-count").textContent = "0 seleccionados";
    await loadChats();
    const created = state.chats.find(item => item.id === chat.id);
    if (created) await openChat(created);
    toast("Grupo creado correctamente.");
  } catch (error) {
    console.error(error);
    toast("No se pudo crear el grupo: " + friendlyError(error), true);
  } finally {
    setBusy(button, false);
  }
}

async function saveProfile() {
  const display_name = $("#profile-display-name").value.trim();
  const username = $("#profile-username").value.trim();
  if (display_name.length < 1 || display_name.length > 60) return toast("El nombre debe tener entre 1 y 60 caracteres.", true);
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) return toast("El usuario debe tener entre 3 y 24 caracteres.", true);
  const button = $("#save-profile");
  setBusy(button, true, "Guardando...");
  const { data, error } = await supabase.from("chatly_profiles")
    .update({ display_name, username, updated_at: new Date().toISOString() })
    .eq("user_id", state.user.id).select().single();
  setBusy(button, false);
  if (error) return toast("No se pudo guardar: " + friendlyError(error), true);
  state.profile = data;
  $("#self-name").textContent = data.display_name;
  $("#self-handle").textContent = "@" + data.username;
  $("#self-avatar").textContent = initials(data.display_name);
  profileDialog.close();
  toast("Perfil actualizado.");
}

async function startOAuth(provider) {
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: window.location.origin + window.location.pathname }
  });
  if (error) toast(friendlyError(error), true);
}

function setTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  $("#theme-label").textContent = theme === "dark" ? "Tema claro" : "Tema oscuro";
  $("#theme-toggle .theme-symbol").textContent = theme === "dark" ? "◐" : "☼";
  try { localStorage.setItem("chatly-theme", theme); } catch {}
}

function bindEvents() {
  $("#tab-login").addEventListener("click", () => setAuthMode("login"));
  $("#tab-register").addEventListener("click", () => setAuthMode("register"));
  $("#auth-form").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("#auth-submit");
    setBusy(button, true, "Conectando...");
    const email = $("#email").value.trim();
    const password = $("#password").value;
    let result;
    if (state.authMode === "register") {
      const displayName = $("#display-name").value.trim();
      if (!displayName) {
        setBusy(button, false);
        return toast("Escribe el nombre que aparecerá en tu perfil.", true);
      }
      result = await supabase.auth.signUp({
        email, password, options: { data: { full_name: displayName } }
      });
    } else {
      result = await supabase.auth.signInWithPassword({ email, password });
    }
    setBusy(button, false);
    if (result.error) return toast(friendlyError(result.error), true);
    if (state.authMode === "register" && !result.data.session) {
      toast("Cuenta creada. Revisa tu correo para confirmar el registro.");
      return;
    }
    if (result.data.user) await handleSession(result.data.user);
  });

  $("#google-login").addEventListener("click", () => startOAuth("google"));
  $("#github-login").addEventListener("click", () => startOAuth("github"));
  $("#logout-button").addEventListener("click", async () => {
    if (state.messageChannel) await supabase.removeChannel(state.messageChannel);
    const { error } = await supabase.auth.signOut();
    if (error) toast(friendlyError(error), true);
    else {
      state.activeChat = null;
      state.chats = [];
      showAuth();
      toast("Sesión cerrada.");
    }
  });

  $("#new-chat").addEventListener("click", () => { peopleDialog.showModal(); $("#people-search").focus(); });
  $("#welcome-new-chat").addEventListener("click", () => { peopleDialog.showModal(); $("#people-search").focus(); });
  $("#people-search").addEventListener("input", event => searchPeople(event.target.value, $("#people-results")));
  $("#new-group").addEventListener("click", () => groupDialog.showModal());
  $("#group-search").addEventListener("input", event => searchPeople(event.target.value, $("#group-results"), true));
  $("#create-group-button").addEventListener("click", createGroup);
  $("#message-form").addEventListener("submit", sendMessage);

  $("#settings-button").addEventListener("click", () => {
    $("#profile-display-name").value = state.profile.display_name;
    $("#profile-username").value = state.profile.username;
    profileDialog.showModal();
  });
  $("#save-profile").addEventListener("click", saveProfile);
  $("#theme-toggle").addEventListener("click", () => setTheme(state.theme === "dark" ? "light" : "dark"));
  $("#open-sidebar").addEventListener("click", () => $("#sidebar").classList.add("open"));
  $("#close-sidebar").addEventListener("click", () => $("#sidebar").classList.remove("open"));
  $("#chat-info").addEventListener("click", () => {
    if (state.activeChat) toast(state.activeChat.kind === "group" ? state.activeChat.subtitle : "Conversación privada de Chatly.");
  });
}

async function init() {
  try {
    const savedTheme = localStorage.getItem("chatly-theme");
    setTheme(savedTheme === "light" ? "light" : "dark");
  } catch { setTheme("dark"); }
  bindEvents();
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    toast(friendlyError(error), true);
    return;
  }
  await handleSession(data.session?.user || null);
  supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user && session.user.id !== state.user?.id) {
      setTimeout(() => handleSession(session.user), 0);
    } else if (!session) {
      state.user = null;
      state.profile = null;
      showAuth();
    }
  });
}

init();
