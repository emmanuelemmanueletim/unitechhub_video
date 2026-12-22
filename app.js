/**
 * UNITECH HUB Video Downloader – Frontend Logic
 * Connects to FastAPI backend
 */

(() => {
  "use strict";

  // ── Config ──────────────────────────────────────────────
  // Change this to your backend URL in production
  const API_BASE = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
    ? "http://127.0.0.1:8000"
    : "http://127.0.0.1:8000"; // replace with your deployed API URL

  // ── DOM refs ────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const videoUrlInput = $("#videoUrl");
  const fetchBtn = $("#fetchBtn");
  const pasteBtn = $("#pasteBtn");
  const loadingState = $("#loadingState");
  const errorState = $("#errorState");
  const errorTitle = $("#errorTitle");
  const errorMessage = $("#errorMessage");
  const resultCard = $("#resultCard");
  const qualitySection = $("#qualitySection");
  const qualityButtons = $("#qualityButtons");
  const videoThumb = $("#videoThumb");
  const videoTitle = $("#videoTitle");
  const videoUploader = $("#videoUploader");
  const videoDuration = $("#videoDuration");
  const videoExtractor = $("#videoExtractor");
  const downloadVideoBtn = $("#downloadVideoBtn");
  const downloadAudioBtn = $("#downloadAudioBtn");
  const progressSection = $("#progressSection");
  const progressBar = $("#progressBar");
  const progressLabel = $("#progressLabel");
  const progressPercent = $("#progressPercent");
  const successSection = $("#successSection");
  const successFilename = $("#successFilename");
  const finalDownloadLink = $("#finalDownloadLink");
  const mobileMenuBtn = $("#mobileMenuBtn");
  const mobileMenu = $("#mobileMenu");
  const loadingTitle = $("#loadingTitle");
  const loadingSub = $("#loadingSub");
  const termsNotice = $("#termsModal");
  const termsDismissBtn = $("#termsDismissBtn");

  // State
  const TERMS_NOTICE_KEY = "unitechHubTermsNoticeDismissed";
  let currentInfo = null;
  let selectedQuality = "best";
  let selectedFormatId = null;

  class RequestFailure extends Error {
    constructor(action, status = 0) {
      super("request-failed");
      this.action = action;
      this.status = status;
    }
  }

  // ── Helpers ─────────────────────────────────────────────
  function show(el) {
    if (el) el.classList.remove("hidden");
  }
  function hide(el) {
    if (el) el.classList.add("hidden");
  }

  function hasDismissedTermsNotice() {
    try {
      return window.localStorage.getItem(TERMS_NOTICE_KEY) === "dismissed"
        || window.localStorage.getItem("unitechHubTermsAccepted") === "accepted";
    } catch {
      return false;
    }
  }

  function initializeTerms() {
    if (!termsNotice || hasDismissedTermsNotice()) return;

    termsNotice.classList.remove("hidden");
    termsDismissBtn?.addEventListener("click", () => {
      termsNotice.classList.add("hidden");
      try {
        window.localStorage.setItem(TERMS_NOTICE_KEY, "dismissed");
      } catch {
        // The notice can still be dismissed for this session if storage is unavailable.
      }
    });
  }
  function setLoading(title, sub) {
    hide(errorState);
    hide(resultCard);
    hide(successSection);
    hide(progressSection);
    show(loadingState);
    if (title) loadingTitle.textContent = title;
    if (sub) loadingSub.textContent = sub;
  }
  function setError(title, msg) {
    hide(loadingState);
    hide(resultCard);
    hide(successSection);
    hide(progressSection);
    show(errorState);
    errorTitle.textContent = title || "Error";
    errorMessage.textContent = msg || "An unexpected error occurred.";
  }
  function clearStates() {
    hide(loadingState);
    hide(errorState);
    hide(progressSection);
    hide(successSection);
  }

  function formatViews(n) {
    if (!n) return "";
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M views";
    if (n >= 1_000) return (n / 1_000).toFixed(1) + "K views";
    return n + " views";
  }

  function friendlyError(action, error) {
    const status = error instanceof RequestFailure ? error.status : 0;
    const isInfo = action === "info";

    if (!status) {
      return {
        title: isInfo ? "Could not reach the video" : "Could not reach the downloader",
        message: "Check your connection and try again in a moment.",
      };
    }

    if (status === 400 || status === 422) {
      return isInfo
        ? { title: "Check the video link", message: "Use a public link from a supported platform, then try again." }
        : { title: "This video could not be downloaded", message: "Try another quality or check that the video is public." };
    }

    if (status === 404) {
      return isInfo
        ? { title: "Video not found", message: "We could not find a public video at that link." }
        : { title: "Download link expired", message: "Start the download again to create a fresh file." };
    }

    if (status === 429) {
      return { title: "Please slow down", message: "Too many requests were sent. Wait a moment and try again." };
    }

    if (status === 408 || status === 504) {
      return { title: "The platform took too long", message: "Please try again in a moment." };
    }

    return {
      title: isInfo ? "Video information unavailable" : "Download unavailable",
      message: "Something went wrong on our side. Please try again shortly.",
    };
  }

  async function readResponse(res) {
    try {
      return await res.json();
    } catch {
      return null;
    }
  }

  function showRequestFailure(action, error) {
    const copy = friendlyError(action, error);
    setError(copy.title, copy.message);
  }

  // ── API calls ───────────────────────────────────────────
  async function fetchVideoInfo(url) {
    setLoading("Fetching video info...", "Contacting the platform and reading available formats");
    fetchBtn.disabled = true;

    try {
      const res = await fetch(`${API_BASE}/api/v1/info`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });

      const data = await readResponse(res);
      if (!res.ok) {
        throw new RequestFailure("info", res.status);
      }
      if (!data || typeof data !== "object") {
        throw new RequestFailure("info", 502);
      }

      currentInfo = data;
      renderResult(data);
    } catch (err) {
      showRequestFailure("info", err);
    } finally {
      fetchBtn.disabled = false;
    }
  }

  async function startDownload({ audioOnly = false } = {}) {
    if (!currentInfo) return;

    const url = videoUrlInput.value.trim();
    clearStates();
    show(progressSection);
    progressBar.style.width = "15%";
    progressPercent.textContent = "15%";
    progressLabel.textContent = audioOnly ? "Extracting audio..." : "Downloading video...";
    downloadVideoBtn.disabled = true;
    downloadAudioBtn.disabled = true;

    // Fake progress while waiting (yt-dlp has no easy progress stream in this simple setup)
    let fake = 15;
    const ticker = setInterval(() => {
      if (fake < 85) {
        fake += Math.random() * 8;
        progressBar.style.width = `${Math.min(fake, 85)}%`;
        progressPercent.textContent = `${Math.min(Math.round(fake), 85)}%`;
      }
    }, 800);

    try {
      const payload = {
        url,
        quality: selectedQuality,
        audio_only: audioOnly,
      };
      if (selectedFormatId && !audioOnly) {
        payload.format_id = selectedFormatId;
      }

      const res = await fetch(`${API_BASE}/api/v1/download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await readResponse(res);
      clearInterval(ticker);

      if (!res.ok) {
        throw new RequestFailure("download", res.status);
      }
      if (!data || typeof data !== "object" || typeof data.download_url !== "string") {
        throw new RequestFailure("download", 502);
      }

      progressBar.style.width = "100%";
      progressPercent.textContent = "100%";
      progressLabel.textContent = "Complete!";

      // Show success
      setTimeout(() => {
        hide(progressSection);
        show(successSection);
        successFilename.textContent = data.filename || data.title || "Your file is ready";
        finalDownloadLink.href = `${API_BASE}${data.download_url}`;
        finalDownloadLink.setAttribute("download", data.filename || "video.mp4");
      }, 400);
    } catch (err) {
      clearInterval(ticker);
      showRequestFailure("download", err);
    } finally {
      downloadVideoBtn.disabled = false;
      downloadAudioBtn.disabled = false;
    }
  }

  // ── Render ──────────────────────────────────────────────
  function renderResult(info) {
    clearStates();
    show(resultCard);

    videoThumb.src = info.thumbnail || "";
    videoThumb.alt = info.title || "Video";
    videoTitle.textContent = info.title || "Untitled";
    videoUploader.innerHTML = `<i class="fas fa-user mr-1"></i>${info.uploader || "Unknown"}`;
    videoDuration.innerHTML = info.duration_string
      ? `<i class="fas fa-clock mr-1"></i>${info.duration_string}`
      : "";
    videoExtractor.textContent = info.extractor || "video";

    // Quality presets
    qualityButtons.innerHTML = "";
    const presets = [
      { id: "best", label: "Best quality", icon: "fa-crown" },
      { id: "1080p", label: "1080p", icon: "fa-tv" },
      { id: "720p", label: "720p", icon: "fa-desktop" },
      { id: "480p", label: "480p", icon: "fa-tablet-alt" },
      { id: "360p", label: "360p", icon: "fa-mobile-alt" },
    ];

    presets.forEach((p, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quality-chip" + (idx === 0 ? " active" : "");
      btn.innerHTML = `<i class="fas ${p.icon}"></i> ${p.label}`;
      btn.dataset.quality = p.id;
      btn.addEventListener("click", () => {
        document.querySelectorAll(".quality-chip").forEach((c) => c.classList.remove("active"));
        btn.classList.add("active");
        selectedQuality = p.id;
        selectedFormatId = null;
      });
      qualityButtons.appendChild(btn);
    });

    show(qualitySection);
    selectedQuality = "best";
    selectedFormatId = null;
  }

  // ── Events ──────────────────────────────────────────────
  fetchBtn.addEventListener("click", () => {
    const url = videoUrlInput.value.trim();
    if (!url) {
      setError("Missing URL", "Please paste a video link first.");
      videoUrlInput.focus();
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      setError("Invalid URL", "URL must start with http:// or https://");
      return;
    }
    fetchVideoInfo(url);
  });

  videoUrlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      fetchBtn.click();
    }
  });

  pasteBtn.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        videoUrlInput.value = text.trim();
        videoUrlInput.focus();
      }
    } catch {
      // Clipboard permission denied – user can paste manually
      videoUrlInput.focus();
    }
  });

  downloadVideoBtn.addEventListener("click", () => startDownload({ audioOnly: false }));
  downloadAudioBtn.addEventListener("click", () => startDownload({ audioOnly: true }));

  mobileMenuBtn?.addEventListener("click", () => {
    const isOpen = mobileMenu.classList.toggle("hidden") === false;
    mobileMenuBtn.setAttribute("aria-expanded", String(isOpen));
    mobileMenuBtn.innerHTML = `<i class="fas fa-${isOpen ? "xmark" : "bars"}"></i>`;
  });

  // Close mobile menu on link click
  mobileMenu?.querySelectorAll("a").forEach((a) => {
    a.addEventListener("click", () => {
      mobileMenu.classList.add("hidden");
      mobileMenuBtn?.setAttribute("aria-expanded", "false");
      if (mobileMenuBtn) mobileMenuBtn.innerHTML = '<i class="fas fa-bars"></i>';
    });
  });

  // ── Init ────────────────────────────────────────────────
  initializeTerms();
})();
