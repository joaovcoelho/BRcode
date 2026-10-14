/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Pure-JS stand-in for the native @vscode/spdlog addon (KTD8). Same exports
// as spdlog 0.15.x. Output channels depend on it: the sidecar tails these files.
const { Buffer } = require('buffer');
const fs = require('fs');
const path = require('path');

const LogLevel = { Trace: 0, Debug: 1, Info: 2, Warning: 3, Error: 4, Critical: 5, Off: 6 };
const NAMES = ['trace', 'debug', 'info', 'warning', 'error', 'critical'];
const pad = (n, w = 2) => String(n).padStart(w, '0');

class Logger {
	constructor(_type, name, filename, filesize, filecount) {
		this.name = name;
		this.filename = filename;
		this.filesize = filesize;
		this.filecount = filecount;
		this.level = LogLevel.Info;
		this.formatted = true;
		this.size = fs.existsSync(filename) ? fs.statSync(filename).size : 0;
	}
	_write(level, message) {
		if (level < this.level || this.level === LogLevel.Off) {
			return;
		}
		let line = message;
		if (this.formatted) {
			const d = new Date();
			line = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)} [${NAMES[level]}] ${message}`;
		}
		line += '\n';
		// ponytail: one rotation slot (file.1), sync appends; spdlog's async N-file rotation if log volume ever matters
		if (this.filesize > 0 && this.size + line.length > this.filesize) {
			fs.renameSync(this.filename, this.filename.replace(/(\.\w+)?$/, '.1$1'));
			this.size = 0;
		}
		fs.appendFileSync(this.filename, line);
		this.size += Buffer.byteLength(line);
	}
	trace(m) { this._write(LogLevel.Trace, m); }
	debug(m) { this._write(LogLevel.Debug, m); }
	info(m) { this._write(LogLevel.Info, m); }
	warn(m) { this._write(LogLevel.Warning, m); }
	error(m) { this._write(LogLevel.Error, m); }
	critical(m) { this._write(LogLevel.Critical, m); }
	getLevel() { return this.level; }
	setLevel(level) { this.level = level; }
	setPattern() { this.formatted = true; }
	clearFormatters() { this.formatted = false; }
	flush() { }
	drop() { }
}

async function createLogger(type, name, filename, filesize, filecount) {
	await fs.promises.mkdir(path.dirname(filename), { recursive: true });
	return new Logger(type, name, filename, filesize, filecount);
}

// `exports.x =` form so Node's cjs-module-lexer exposes named ESM exports
// (the EH does `await import('@vscode/spdlog')` and calls `_spdlog.setFlushOn`).
exports.version = 11500;
exports.LogLevel = LogLevel;
exports.Logger = Logger;
exports.setLevel = function () { };
exports.setFlushOn = function () { };
exports.createRotatingLogger = (...a) => createLogger('rotating', ...a);
exports.createAsyncRotatingLogger = (...a) => createLogger('rotating_async', ...a);
