import React, { useEffect, useRef, useState } from 'react';
import { Camera, ShieldAlert } from 'lucide-react';
import { apiClient } from '../services/api';

interface Props {
  assessmentId?: number;
  contestId?: number;
  examTitle: string;
  isSubmitted: boolean;
  children: React.ReactNode;
}

export function ProctoringMonitor({
  assessmentId,
  contestId,
  examTitle,
  isSubmitted,
  children,
}: Props) {
  const [consentGiven, setConsentGiven] = useState(false);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [cameraStatus, setCameraStatus] = useState<'NOT_STARTED' | 'ACTIVE' | 'DENIED' | 'FAILED'>(
    'NOT_STARTED',
  );
  const [tabSwitches, setTabSwitches] = useState(0);
  const [copyPastes, setCopyPastes] = useState(0);
  const [flagged, setFlagged] = useState(false);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionIdRef = useRef<number | null>(null);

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
  };

  useEffect(() => {
    if (isSubmitted) {
      void stopCameraAndEndSession();
    }
  }, [isSubmitted]);

  useEffect(() => {
    return () => {
      void stopCameraAndEndSession();
    };
  }, []);

  const startProctoring = async () => {
    if (starting || isSubmitted) return;
    setStarting(true);
    let camState: 'ACTIVE' | 'DENIED' | 'FAILED' = 'FAILED';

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
    setConsentGiven(true);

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
    } catch {
      // Exam remains usable even if telemetry fails transiently
    } finally {
      setStarting(false);
    }
  };

  // Attach MediaStream to preview video element once rendered
  useEffect(() => {
    if (videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [consentGiven, cameraStatus]);

  // Periodically send ephemeral live snapshot while exam is active (wiped on exam end; no video recording)
  useEffect(() => {
    if (!sessionId || isSubmitted || cameraStatus !== 'ACTIVE') return;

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
        // Ignore snapshot capture issues
      }
    };

    const initialTimer = window.setTimeout(sendSnapshot, 1500);
    const interval = window.setInterval(sendSnapshot, 12_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [sessionId, isSubmitted, cameraStatus]);

  // Browser tab-switch & visibility monitoring
  useEffect(() => {
    if (!sessionId || isSubmitted) return;

    const reportEvent = (
      eventType:
        | 'TAB_SWITCH'
        | 'WINDOW_BLUR'
        | 'COPY_ATTEMPT'
        | 'PASTE_ATTEMPT'
        | 'CUT_ATTEMPT'
        | 'RIGHT_CLICK',
      details: string,
    ) => {
      void apiClient
        .recordProctoringEvent(sessionId, {
          eventType,
          details,
        })
        .then((res) => {
          setTabSwitches(res.data.tabSwitchCount);
          setCopyPastes(res.data.copyPasteCount);
          setFlagged(res.data.flaggedForReview);
          if (res.data.warningMessage) {
            setWarningMsg(res.data.warningMessage);
          }
        })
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

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
    };
  }, [sessionId, isSubmitted]);

  const handleClipboardBlock = (
    e: React.ClipboardEvent<HTMLDivElement>,
    eventType: 'COPY_ATTEMPT' | 'PASTE_ATTEMPT' | 'CUT_ATTEMPT',
  ) => {
    if (isSubmitted || !sessionId) return;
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
    if (isSubmitted || !sessionId) return;
    e.preventDefault();
    void apiClient
      .recordProctoringEvent(sessionId, {
        eventType: 'RIGHT_CLICK',
        details: 'Context menu blocked inside exam container',
      })
      .catch(() => undefined);
  };

  if (!isSubmitted && !consentGiven) {
    return (
      <div className="card" style={{ borderColor: '#bfdbfe', background: '#eff6ff' }}>
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Camera size={18} /> Proctored Exam Notice — {examTitle}
        </h3>
        <ul style={{ fontSize: 13, color: '#1e3a8a', paddingLeft: 18 }}>
          <li>Webcam invigilation shows a live monitoring preview to authorized Coordinators &amp; Admin only while the exam is running.</li>
          <li><strong>Privacy:</strong> No continuous video is recorded or archived; live monitoring frames are automatically deleted when your exam finishes.</li>
          <li>Copy/paste, cut, right-click context menu, and tab/window switches are monitored and logged inside the exam workspace.</li>
          <li>A single accidental window blur does not auto-disqualify you; repeated switches/attempts (3+) are flagged for invigilator review.</li>
          <li>Note: Browser environments cannot enforce OS-level kiosk locking or block external physical devices.</li>
        </ul>
        <button
          type="button"
          className="btn-primary"
          disabled={starting}
          onClick={() => void startProctoring()}
        >
          {starting ? 'Initializing Camera & Session...' : 'I Understand — Enable Invigilation & Begin'}
        </button>
      </div>
    );
  }

  return (
    <div
      onCopy={(e) => handleClipboardBlock(e, 'COPY_ATTEMPT')}
      onPaste={(e) => handleClipboardBlock(e, 'PASTE_ATTEMPT')}
      onCut={(e) => handleClipboardBlock(e, 'CUT_ATTEMPT')}
      onContextMenu={handleContextMenu}
      style={{ userSelect: isSubmitted ? 'auto' : 'none' }}
    >
      {!isSubmitted && (
        <div
          className="card"
          style={{
            marginBottom: 14,
            borderColor: flagged ? '#ef4444' : '#bfdbfe',
            background: flagged ? '#fef2f2' : '#f8fafc',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: 1, fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
              <ShieldAlert size={15} />
              Proctoring Active • Camera: {cameraStatus} • Tab Switches: {tabSwitches} • Copy/Paste Blocked: {copyPastes}
              {flagged && <span className="badge badge-danger">Flagged for Coordinator Review</span>}
            </div>
            <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>
              Live preview active (zero archived video; wiped on submission). Browser security limits apply.
            </div>
            {warningMsg && (
              <div style={{ color: '#b91c1c', fontWeight: 600, marginTop: 4 }}>{warningMsg}</div>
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
                background: '#0f172a',
              }}
            />
          )}
        </div>
      )}
      {children}
    </div>
  );
}
