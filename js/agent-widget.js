(() => {
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "/css/agent-widget.css";
  document.head.append(style);

  const shell = document.createElement("section");
  shell.className = "shaheen-agent";
  shell.setAttribute("aria-label", "AI portfolio assistant");
  shell.innerHTML = `
    <button class="shaheen-agent-toggle" type="button" aria-expanded="false" aria-controls="shaheen-agent-panel">
      <span aria-hidden="true">✦</span><span>اسأل المساعد</span>
    </button>
    <div class="shaheen-agent-panel" id="shaheen-agent-panel" hidden>
      <header class="shaheen-agent-header">
        <div><strong>SHAHEEN AI</strong><small>Portfolio assistant</small></div>
        <button class="shaheen-agent-close" type="button" aria-label="Close assistant">×</button>
      </header>
      <div class="shaheen-agent-messages" aria-live="polite">
        <p class="shaheen-agent-note">مرحباً! اسألني عن المشاريع أو ابدأ بـ <code>search:</code> للبحث في الويب.</p>
      </div>
      <form class="shaheen-agent-form">
        <label class="shaheen-agent-sr" for="shaheen-agent-input">Your message</label>
        <textarea id="shaheen-agent-input" rows="1" maxlength="4000" placeholder="اكتب رسالتك..." required></textarea>
        <button type="submit" aria-label="Send message">➤</button>
      </form>
      <p class="shaheen-agent-status" role="status">Ready</p>
    </div>`;
  document.body.append(shell);

  const toggle = shell.querySelector(".shaheen-agent-toggle");
  const close = shell.querySelector(".shaheen-agent-close");
  const panel = shell.querySelector(".shaheen-agent-panel");
  const form = shell.querySelector(".shaheen-agent-form");
  const input = shell.querySelector("textarea");
  const messagesNode = shell.querySelector(".shaheen-agent-messages");
  const status = shell.querySelector(".shaheen-agent-status");
  const history = [];

  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) input.focus();
  }

  function addMessage(role, text) {
    const message = document.createElement("p");
    message.className = `shaheen-agent-message ${role}`;
    message.textContent = text;
    messagesNode.append(message);
    messagesNode.scrollTop = messagesNode.scrollHeight;
    return message;
  }

  toggle.addEventListener("click", () => setOpen(panel.hidden));
  close.addEventListener("click", () => setOpen(false));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const content = input.value.trim();
    if (!content) return;

    addMessage("user", content);
    history.push({ role: "user", content });
    input.value = "";
    status.textContent = "Thinking…";
    const pending = addMessage("assistant", "…");
    form.querySelector("button").disabled = true;

    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-12) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Assistant is unavailable.");
      pending.textContent = result.reply;
      history.push({ role: "assistant", content: result.reply });
      status.textContent = `Answered by ${result.provider}`;
    } catch (error) {
      pending.textContent = error.message;
      status.textContent = "Please try again";
      history.pop();
    } finally {
      form.querySelector("button").disabled = false;
      input.focus();
    }
  });
})();
