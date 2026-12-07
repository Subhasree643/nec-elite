import React, { useEffect, useRef, useState } from 'react';
import { Camera, Maximize2, ShieldAlert } from 'lucide-react';
import { apiClient } from '../services/api';

interface Props {
  assessmentId?: number;
  contestId?: number;
  examTitle: string;
  isSubmitted: boolean;
  onTerminated?: (reason: string) => void;
  children: React.ReactNode;
}

export function ProctoringMonitor({
  assessmentId,
  contestId,
  examTitle,
  isSubmitted,
  onTerminated,
  children,
}: Props) {
  const [consentGiven, setConsentGiven] = useState(false);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [cameraStatus, setCameraStatus] = useState<'NOT_STARTED' | 'ACTIVE' | 'DENIED' | 'FAILED'>(
    'NOT_STARTED',
  );
  const [tabSwitches, setTabSwitches] = useState(0);
  const [copyPastes, setCopyPastes] = useState(0);
  const [fullscreenExits, setFullscreenExits] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [flagged, setFlagged] = useState(false);
  const [isTerminated, setIsTerminated] = useState(false);
  const [terminatedReason, setTerminatedReason] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionIdRef = useRef<number | null>(null);
  const isTerminatedRef = useRef(false);

  const stopCameraAndEndSession = async () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (sessionIdRef.current != null) {
      const sid = sessionIdRef.current;
      sessionIdRef.current = null;
      setSessionId(null);
      await apiClient.endProctoringSession(sid).catch(() => undefined);
    }
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
  };

  useEffect(() => {
    if (isSubmitted || isTerminated) {
      void stopCameraAndEndSession();
    }
  }, [isSubmitted, isTerminated]);

  useEffect(() => {
    return () => {
      void stopCameraAndEndSession();
    };
  }, []);

  const requestExamFullscreen = async () => {
    try {
      const root = document.documentElement;
      if (root?.requestFullscreen && !document.fullscreenElement) {
        await root.requestFullscreen();
        setIsFullscreen(true);
      }
    } catch {
      // Browser may require gesture click — warning overlay gives explicit Re-enter button
    }
  };

  const startProctoring = async () => {
    if (starting || isSubmitted) return;
    setStarting(true);
    setStartError(null);
    let camState: 'ACTIVE' | 'DENIED' | 'FAILED' = 'FAILED';

    await requestExamFullscreen();

    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 320, height: 240 },
          audio: false,
        });
        streamRef.current = stream;
        camState = 'ACTIVE';
      }
    } catch (err) {
      const msg = err instanceof Error ? err.name : '';
      camState = msg === 'NotAllowedError' || msg === 'PermissionDeniedError' ? 'DENIED' : 'FAILED';
    }

    setCameraStatus(camState);

    try {
      const res = await apiClient.startProctoringSession({
        assessmentId,
        contestId,
        consentAccepted: true,
        cameraStatus: camState,
      });
      sessionIdRef.current = res.data.sessionId;
      setSessionId(res.data.sessionId);
      setFlagged(res.data.flaggedForReview);
      setConsentGiven(true);
      if (typeof res.data === 'object' && 'fullscreenExitCount' in res.data) {
        setFullscreenExits(Number((res.data as { fullscreenExitCount?: number }).fullscreenExitCount ?? 0));
      }
      if (typeof res.data === 'object' && 'isTerminated' in res.data && (res.data as { isTerminated?: boolean }).isTerminated) {
        isTerminatedRef.current = true;
        setIsTerminated(true);
        const reason = 'Attempt permanently terminated due to fullscreen exit policy.';
        setTerminatedReason(reason);
        onTerminated?.(reason);
      }
    } catch (err) {
      if (streamRef.current) {
        for (const t of streamRef.current.getTracks()) t.stop();
        streamRef.current = null;
      }
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => undefined);
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to start proctored session. This attempt may be blocked by policy.';
      setStartError(message);
      if (message.toLowerCase().includes('blocked') || message.toLowerCase().includes('terminated')) {
        isTerminatedRef.current = true;
        setIsTerminated(true);
        setTerminatedReason(message);
        onTerminated?.(message);
      }
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    if (videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [consentGiven, cameraStatus]);

  useEffect(() => {
    if (!sessionId || isSubmitted || isTerminated || cameraStatus !== 'ACTIVE') return;

    const sendSnapshot = () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const snapshotBase64 = canvas.toDataURL('image/jpeg', 0.45);
        void apiClient
          .uploadProctoringSnapshot(sessionId, {
            cameraStatus: 'ACTIVE',
            snapshotBase64,
          })
          .catch(() => undefined);
      } catch {
        // Ignore transient capture issues
      }
    };

    const initialTimer = window.setTimeout(sendSnapshot, 1500);
    const interval = window.setInterval(sendSnapshot, 12_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [sessionId, isSubmitted, isTerminated, cameraStatus]);

  // Monitor fullscreen exits, tab switches, window blur, and global keyboard clipboard shortcuts
  useEffect(() => {
    if (!sessionId || isSubmitted || isTerminated) return;

    const handleEventResponse = (res: {
      data: {
        tabSwitchCount: number;
        copyPasteCount: number;
        fullscreenExitCount?: number;
        flaggedForReview: boolean;
        isTerminated?: boolean;
        terminatedReason?: string | null;
        warningMessage: string | null;
      };
    }) => {
      setTabSwitches(res.data.tabSwitchCount);
      setCopyPastes(res.data.copyPasteCount);
      if (typeof res.data.fullscreenExitCount === 'number') {
        setFullscreenExits(res.data.fullscreenExitCount);
      }
      setFlagged(res.data.flaggedForReview);
      if (res.data.warningMessage) {
        setWarningMsg(res.data.warningMessage);
      }
      if (res.data.isTerminated) {
        isTerminatedRef.current = true;
        setIsTerminated(true);
        const reason =
          res.data.terminatedReason ??
          'Attempt permanently terminated after exiting fullscreen 3 times.';
        setTerminatedReason(reason);
        onTerminated?.(reason);
      }
    };

    const reportEvent = (
      eventType:
        | 'TAB_SWITCH'
        | 'WINDOW_BLUR'
        | 'COPY_ATTEMPT'
        | 'PASTE_ATTEMPT'
        | 'CUT_ATTEMPT'
        | 'CONTEXT_MENU_ATTEMPT'
        | 'FULLSCREEN_EXIT',
      details: string,
    ) => {
      if (isTerminatedRef.current) return;
      void apiClient
        .recordProctoringEvent(sessionId, { eventType, details })
        .then(handleEventResponse)
        .catch(() => undefined);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        reportEvent('TAB_SWITCH', 'Browser tab hidden during active exam');
      }
    };

    const onBlur = () => {
      reportEvent('WINDOW_BLUR', 'Browser window lost focus during active exam');
    };

    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active && !isSubmitted && !isTerminatedRef.current) {
        reportEvent('FULLSCREEN_EXIT', 'Exited fullscreen mode during active proctored exam');
      }
    };

    const onKeyDownCapture = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'a'].includes(e.key.toLowerCase())) {
        const lower = e.key.toLowerCase();
        if (lower === 'a') return;
        e.preventDefault();
        e.stopPropagation();
        const ev =
          lower === 'c' ? 'COPY_ATTEMPT' : lower === 'v' ? 'PASTE_ATTEMPT' : 'CUT_ATTEMPT';
        reportEvent(ev, `Keyboard shortcut blocked (${e.ctrlKey ? 'Ctrl' : 'Cmd'}+${e.key.toUpperCase()})`);
      }
    };

    setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('keydown', onKeyDownCapture, true);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('keydown', onKeyDownCapture, true);
    };
  }, [sessionId, isSubmitted, isTerminated, onTerminated]);

  const handleClipboardBlock = (
    e: React.ClipboardEvent<HTMLDivElement>,
    eventType: 'COPY_ATTEMPT' | 'PASTE_ATTEMPT' | 'CUT_ATTEMPT',
  ) => {
    if (isSubmitted || isTerminated || !sessionId) return;
    e.preventDefault();
    void apiClient
      .recordProctoringEvent(sessionId, {
        eventType,
        details: `${eventType} blocked inside exam container`,
      })
      .then((res) => {
        setCopyPastes(res.data.copyPasteCount);
        setFlagged(res.data.flaggedForReview);
        setWarningMsg(res.data.warningMessage ?? 'Copy/paste/cut is disabled during proctored exams.');
      })
      .catch(() => undefined);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isSubmitted || isTerminated || !sessionId) return;
    e.preventDefault();
    void apiClient
      .recordProctoringEvent(sessionId, {
        eventType: 'CONTEXT_MENU_ATTEMPT',
        details: 'Context menu blocked inside exam container',
      })
      .then((res) => {
        setCopyPastes(res.data.copyPasteCount);
        setWarningMsg(res.data.warningMessage ?? 'Right-click context menu is disabled during the exam.');
      })
      .catch(() => undefined);
  };

  if (isTerminated) {
    return (
      <div
        className="card"
        style={{
          borderColor: '#ef4444',
          background: '#fef2f2',
          color: '#7f1d1d',
        }}
      >
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldAlert size={20} /> Exam Terminated &amp; Permanently Blocked
        </h3>
        <p style={{ margin: '8px 0' }}>
          {terminatedReason ??
            'Your attempt was permanently terminated after exiting fullscreen mode 3 times.'}
        </p>
        <p style={{ fontSize: 13, marginBottom: 0 }}>
          Further attempts or submissions are blocked. Contact your Administrator to review proctoring
          logs and reset access if approved.
        </p>
      </div>
    );
  }

  if (!isSubmitted && !consentGiven) {
    return (
      <div className="card" style={{ borderColor: '#bfdbfe', background: '#eff6ff' }}>
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Camera size={18} /> Proctored Fullscreen Exam Notice — {examTitle}
        </h3>
        <ul style={{ fontSize: 13, color: '#1e3a8a', paddingLeft: 18 }}>
          <li>
            <strong>Mandatory Fullscreen Policy:</strong> Clicking Start enters fullscreen mode automatically. Exiting fullscreen is allowed at most twice with warnings; the <strong>3rd fullscreen exit permanently terminates &amp; blocks</strong> your attempt until Admin reset.
          </li>
          <li>
            <strong>Clipboard &amp; Context Restriction:</strong> Copy, paste, cut, and right-click context menus (including inside the code editor) are blocked and logged.
          </li>
          <li>
            <strong>Webcam Invigilation:</strong> Shows a live monitoring preview to authorized Coordinators &amp; Admin only while active (zero video recording; frames wiped immediately upon completion).
          </li>
        </ul>
        {startError && (
          <div className="error-text" style={{ marginBottom: 10 }}>
            {startError}
          </div>
        )}
        <button
          type="button"
          className="btn-primary"
          disabled={starting}
          onClick={() => void startProctoring()}
        >
          {starting ? 'Entering Fullscreen & Initializing...' : 'Enter Fullscreen & Begin Exam'}
        </button>
      </div>
    );
  }

  return (
    <div
      onCopyCapture={(e) => handleClipboardBlock(e, 'COPY_ATTEMPT')}
      onPasteCapture={(e) => handleClipboardBlock(e, 'PASTE_ATTEMPT')}
      onCutCapture={(e) => handleClipboardBlock(e, 'CUT_ATTEMPT')}
      onContextMenuCapture={handleContextMenu}
      style={{ userSelect: isSubmitted ? 'auto' : 'none' }}
    >
      {!isSubmitted && (
        <div
          className="card"
          style={{
            marginBottom: 14,
            borderColor: flagged || fullscreenExits > 0 ? '#ef4444' : '#bfdbfe',
            background: flagged || fullscreenExits > 0 ? '#fef2f2' : '#f8fafc',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: 1, fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, flexWrap: 'wrap' }}>
              <ShieldAlert size={15} />
              <span>
                Proctoring Active • Camera: {cameraStatus} • Fullscreen Exits: {fullscreenExits}/3 • Tab Switches: {tabSwitches} • Clipboard Blocked: {copyPastes}
              </span>
              {flagged && <span className="badge badge-danger">Flagged for Review</span>}
            </div>
            {!isFullscreen && (
              <div
                style={{
                  marginTop: 8,
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: '#fee2e2',
                  color: '#991b1b',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <span>
                  <strong>Fullscreen Required ({fullscreenExits}/3 exits recorded):</strong> Re-enter fullscreen immediately. On the 3rd exit your exam will permanently terminate.
                </span>
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  onClick={() => void requestExamFullscreen()}
                >
                  <Maximize2 size={13} /> Re-enter Fullscreen
                </button>
              </div>
            )}
            {warningMsg && (
              <div style={{ color: '#b91c1c', fontWeight: 600, marginTop: 6 }}>{warningMsg}</div>
            )}
          </div>
          {cameraStatus === 'ACTIVE' && (
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              style={{
                width: 112,
                height: 84,
                borderRadius: 6,
                objectFit: 'cover',
                border: '1px solid var(--border)',
              }}
            />
          )}
        </div>
      )}
      {children}
    </div>
  );
}
