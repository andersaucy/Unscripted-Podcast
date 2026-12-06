/**
 * iMake Premiere Bridge — host side (ExtendScript).
 *
 * The CEP panel hands over a call file and expects a result file. Both sides
 * talk through files because evalScript truncates long strings in either
 * direction, and a single `run` can carry a few hundred KB of arguments.
 *
 * ExtendScript has no JSON, so json2 is inlined below.
 */

// ------------------------------------------------------------------ json2
if (typeof JSON !== "object") { JSON = {}; }

(function () {
    "use strict";

    function f(n) { return n < 10 ? "0" + n : n; }

    if (typeof Date.prototype.toJSON !== "function") {
        Date.prototype.toJSON = function () {
            return isFinite(this.valueOf())
                ? this.getUTCFullYear() + "-" + f(this.getUTCMonth() + 1) + "-" + f(this.getUTCDate()) +
                  "T" + f(this.getUTCHours()) + ":" + f(this.getUTCMinutes()) + ":" + f(this.getUTCSeconds()) + "Z"
                : null;
        };
    }

    var cx = /[\u0000\u00ad\u0600-\u0604\u070f\u17b4\u17b5\u200c-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff0-\uffff]/g,
        escapable = /[\\\"\x00-\x1f\x7f-\x9f\u00ad\u0600-\u0604\u070f\u17b4\u17b5\u200c-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff0-\uffff]/g,
        gap,
        indent,
        meta = { "\b": "\\b", "\t": "\\t", "\n": "\\n", "\f": "\\f", "\r": "\\r", "\"": "\\\"", "\\": "\\\\" },
        rep;

    function quote(string) {
        escapable.lastIndex = 0;
        return escapable.test(string)
            ? "\"" + string.replace(escapable, function (a) {
                  var c = meta[a];
                  return typeof c === "string" ? c : "\\u" + ("0000" + a.charCodeAt(0).toString(16)).slice(-4);
              }) + "\""
            : "\"" + string + "\"";
    }

    function str(key, holder) {
        var i, k, v, length, mind = gap, partial, value = holder[key];

        if (value && typeof value === "object" && typeof value.toJSON === "function") {
            value = value.toJSON(key);
        }
        if (typeof rep === "function") { value = rep.call(holder, key, value); }

        switch (typeof value) {
        case "string":
            return quote(value);
        case "number":
            return isFinite(value) ? String(value) : "null";
        case "boolean":
        case "null":
            return String(value);
        case "object":
            if (!value) { return "null"; }
            gap += indent;
            partial = [];
            if (Object.prototype.toString.apply(value) === "[object Array]") {
                length = value.length;
                for (i = 0; i < length; i += 1) { partial[i] = str(i, value) || "null"; }
                v = partial.length === 0
                    ? "[]"
                    : gap
                        ? "[\n" + gap + partial.join(",\n" + gap) + "\n" + mind + "]"
                        : "[" + partial.join(",") + "]";
                gap = mind;
                return v;
            }
            if (rep && typeof rep === "object") {
                length = rep.length;
                for (i = 0; i < length; i += 1) {
                    if (typeof rep[i] === "string") {
                        k = rep[i];
                        v = str(k, value);
                        if (v) { partial.push(quote(k) + (gap ? ": " : ":") + v); }
                    }
                }
            } else {
                for (k in value) {
                    if (Object.prototype.hasOwnProperty.call(value, k)) {
                        v = str(k, value);
                        if (v) { partial.push(quote(k) + (gap ? ": " : ":") + v); }
                    }
                }
            }
            v = partial.length === 0
                ? "{}"
                : gap
                    ? "{\n" + gap + partial.join(",\n" + gap) + "\n" + mind + "}"
                    : "{" + partial.join(",") + "}";
            gap = mind;
            return v;
        }
    }

    if (typeof JSON.stringify !== "function") {
        JSON.stringify = function (value, replacer, space) {
            var i;
            gap = "";
            indent = "";
            if (typeof space === "number") {
                for (i = 0; i < space; i += 1) { indent += " "; }
            } else if (typeof space === "string") {
                indent = space;
            }
            rep = replacer;
            if (replacer && typeof replacer !== "function" &&
                    (typeof replacer !== "object" || typeof replacer.length !== "number")) {
                throw new Error("JSON.stringify");
            }
            return str("", { "": value });
        };
    }

    if (typeof JSON.parse !== "function") {
        JSON.parse = function (text, reviver) {
            var j;

            function walk(holder, key) {
                var k, v, value = holder[key];
                if (value && typeof value === "object") {
                    for (k in value) {
                        if (Object.prototype.hasOwnProperty.call(value, k)) {
                            v = walk(value, k);
                            if (v !== undefined) { value[k] = v; } else { delete value[k]; }
                        }
                    }
                }
                return reviver.call(holder, key, value);
            }

            text = String(text);
            cx.lastIndex = 0;
            if (cx.test(text)) {
                text = text.replace(cx, function (a) {
                    return "\\u" + ("0000" + a.charCodeAt(0).toString(16)).slice(-4);
                });
            }

            if (/^[\],:{}\s]*$/.test(
                    text.replace(/\\(?:["\\\/bfnrt]|u[0-9a-fA-F]{4})/g, "@")
                        .replace(/"[^"\\\n\r]*"|true|false|null|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?/g, "]")
                        .replace(/(?:^|:|,)(?:\s*\[)+/g, ""))) {
                j = eval("(" + text + ")");
                return typeof reviver === "function" ? walk({ "": j }, "") : j;
            }

            throw new SyntaxError("JSON.parse");
        };
    }
}());

// ------------------------------------------------------------------- files
function __prbridge_read(filePath) {
    var handle = new File(filePath);
    if (!handle.exists) { throw new Error("file not found: " + filePath); }
    handle.encoding = "UTF-8";
    if (!handle.open("r")) { throw new Error("cannot open: " + filePath); }
    var text = handle.read();
    handle.close();
    return text;
}

function __prbridge_write(filePath, text) {
    var handle = new File(filePath);
    handle.encoding = "UTF-8";
    if (!handle.open("w")) { throw new Error("cannot write: " + filePath); }
    handle.write(text);
    handle.close();
}

function __prbridge_where(error) {
    if (!error) { return null; }
    var parts = [];
    if (error.line) { parts.push("line " + error.line); }
    // A snippet compiled with new Function has a numeric fileName; only a
    // real path is worth repeating back to the caller.
    if (error.fileName && String(error.fileName).indexOf("/") !== -1) {
        parts.push(String(error.fileName));
    }
    if (error.source && error.line) {
        var lines = String(error.source).split("\n");
        var offending = lines[error.line - 1];
        if (offending) { parts.push(offending.replace(/^\s+/, "").slice(0, 200)); }
    }
    return parts.length ? parts.join("  ") : null;
}

/**
 * Run one call. `callPath` holds {code|file, args}; the snippet is used as a
 * function body receiving `args`, so `return x` inside it is the result —
 * the same shape the UXP panel gives its snippets.
 */
function __prbridge_call(callPath, resultPath) {
    var output;
    try {
        var call = JSON.parse(__prbridge_read(callPath));
        var code = call.code;
        if (!code && call.file) { code = __prbridge_read(call.file); }
        if (typeof code !== "string" || !code.length) {
            throw new Error("nothing to run: pass args.file or args.code");
        }
        var body = new Function("args", code);
        var value = body(call.args || {});
        output = { ok: true, result: (value === undefined ? null : value) };
    } catch (error) {
        output = {
            ok: false,
            error: (error && error.message) ? String(error.message) : String(error),
            stack: __prbridge_where(error)
        };
    }

    var text;
    try {
        text = JSON.stringify(output);
    } catch (serialisation) {
        text = "{\"ok\":false,\"error\":\"result is not JSON-serialisable: " +
            String(serialisation.message || serialisation).replace(/"/g, "'") + "\"}";
    }
    __prbridge_write(resultPath, text);
    return "WROTE";
}
