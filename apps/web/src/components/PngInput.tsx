import { bytesToBase64 } from "@mc-studio/bedrock";
import { ImagePlus } from "lucide-react";
import { useState } from "react";

export function PngInput({
  label,
  onLoad,
}: { label: string; onLoad: (base64: string, name: string) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <label className="action relative w-full overflow-hidden border border-dashed border-zinc-600 focus-within:border-emerald-400">
        <ImagePlus size={16} />
        {busy ? "读取中…" : label}
        <input
          className="absolute inset-0 w-full cursor-pointer opacity-0"
          type="file"
          accept="image/png,.png"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            e.target.value = "";
            setError("");
            setBusy(true);
            try {
              const bytes = new Uint8Array(await file.arrayBuffer());
              if (![137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b))
                throw new Error();
              const image = await createImageBitmap(file);
              image.close();
              onLoad(bytesToBase64(bytes), file.name.replace(/\.png$/i, ""));
            } catch {
              setError("无法读取图片，请选择有效的 PNG 文件。");
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {error && (
        <p className="mt-2 text-sm text-red-300" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
