const ZXING_DIR = "../vendor/zxing-wasm-3.1.6/";

importScripts(ZXING_DIR + "zxing-reader.js");

const ready = ZXingWASM.prepareZXingModule({
	overrides: {
		locateFile: (file, prefix) =>
			file.endsWith(".wasm") ? ZXING_DIR + file : prefix + file,
	},
	fireImmediately: true,
});
ready.catch(() => {});

self.onmessage = async ({ data: { id, width, height, pixels } }) => {
	try {
		await ready;
	} catch (e) {
		self.postMessage({ id, missing: true });
		return;
	}
	try {
		const reads = await ZXingWASM.readBarcodes(
			{ width, height, data: new Uint8ClampedArray(pixels) },
			{ formats: ["QRCode"], tryHarder: true },
		);
		self.postMessage({
			id,
			reads: reads.map(({ text, position }) => ({ text, position })),
		});
	} catch (e) {
		self.postMessage({ id, error: String((e && e.message) || e) });
	}
};
