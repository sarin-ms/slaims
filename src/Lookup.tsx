import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Camera, Search } from "lucide-react";
import {
  assetTag,
  qrLocator,
  type LookupInput,
  type Session,
} from "../shared/contracts";
import { AssetRecord } from "./AssetRecord";

type Detector = {
  detect(video: HTMLVideoElement): Promise<{ rawValue: string }[]>;
};
const BarcodeDetector = (
  globalThis as typeof globalThis & {
    BarcodeDetector?: new (options: { formats: string[] }) => Detector;
  }
).BarcodeDetector;

function qrFromLabel(value: string) {
  try {
    const url = new URL(value);
    if (
      url.origin === window.location.origin &&
      url.pathname === "/lookup" &&
      !url.search
    ) {
      return qrLocator.parse(url.hash.slice(1));
    }
  } catch {
    // Invalid or unrelated QR labels can be replaced by manual tag entry.
  }
  return null;
}

function CameraView({
  read,
  failed,
}: {
  read: (value: string) => void;
  failed: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const reportCode = useEffectEvent(read);
  const reportError = useEffectEvent(failed);
  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;
    void (async () => {
      try {
        const detector = new BarcodeDetector!({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const element = video.current!;
        element.srcObject = stream;
        await element.play();
        const scan = async () => {
          try {
            const [code] = await detector.detect(element);
            if (stopped) return;
            if (code) reportCode(code.rawValue);
            else timer = setTimeout(() => void scan(), 250);
          } catch {
            if (!stopped) reportError();
          }
        };
        if (!stopped) void scan();
      } catch {
        if (!stopped) reportError();
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  return (
    <video
      ref={video}
      className="lookup-camera"
      muted
      playsInline
      aria-label="QR camera preview"
    />
  );
}

export function Lookup({
  session,
  labId,
  locator,
}: {
  session: Session;
  labId?: string;
  locator?: string;
}) {
  const [value, setValue] = useState("");
  const [source, setSource] = useState<LookupInput | null>(
    locator ? { kind: "qr", value: locator, labId } : null,
  );
  const [error, setError] = useState("");
  const [camera, setCamera] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const submit = (raw: string, scanned = false) => {
    setCamera(false);
    setSource(null);
    const clean = raw.trim();
    const qr = qrFromLabel(clean);
    const tag = assetTag.safeParse(clean);
    if (qr) setSource({ kind: "qr", value: qr, labId });
    else if (!scanned && tag.success)
      setSource({ kind: "tag", value: tag.data, labId });
    else {
      setError(
        "Enter the tag printed below the QR code or paste a local SLAIMS QR link.",
      );
      return;
    }
    setError("");
    setAttempt((count) => count + 1);
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit(value);
  };
  return (
    <>
      <form onSubmit={onSubmit} className="lookup-form">
        <label htmlFor="lookup-value">Asset tag or QR link</label>
        <div className="record-actions">
          <input
            id="lookup-value"
            autoComplete="off"
            maxLength={160}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <button className="button primary" type="submit">
            <Search /> Find asset
          </button>
          {!camera && (
            <button
              className="button"
              type="button"
              onClick={() => {
                setSource(null);
                if (!BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
                  setError(
                    "Camera scanning is unavailable in this browser. Enter the printed tag or paste a QR link.",
                  );
                  return;
                }
                setError("");
                setCamera(true);
              }}
            >
              <Camera /> Scan QR
            </button>
          )}
          {camera && (
            <button
              className="button"
              type="button"
              onClick={() => setCamera(false)}
            >
              Stop camera
            </button>
          )}
        </div>
      </form>
      {camera && (
        <CameraView
          read={(raw) => submit(raw, true)}
          failed={() => {
            setCamera(false);
            setError(
              "Could not use the camera. Enter the printed tag or paste a QR link.",
            );
          }}
        />
      )}
      {error && (
        <p className="validation" role="alert">
          {error}
        </p>
      )}
      {source && (
        <AssetRecord key={attempt} source={source} session={session} />
      )}
    </>
  );
}
