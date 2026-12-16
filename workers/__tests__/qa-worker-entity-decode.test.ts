// QA (catalog proxy lane): entity decoding in Worker feed transforms.
import { describe, expect, it } from "vitest";
import { triviaDecode, triviaRows, xmlDecode, faaRows } from "../extraSources";

describe("triviaDecode", () => {
  it("decodes the typographic entities OpenTDB's default encoding uses", () => {
    expect(triviaDecode("Who wrote &ldquo;Hamlet&rdquo;? It&rsquo;s &hellip;")).toBe("Who wrote “Hamlet”? It’s …");
    expect(triviaDecode("Pok&eacute;mon &Uuml;ber &ntilde; &#9733; &#x2605;")).toBe("Pokémon Über ñ ★ ★");
  });

  it("decodes once (no double decode of &amp;lt;) and leaves unknown entities alone", () => {
    expect(triviaDecode("x &amp;lt; y")).toBe("x &lt; y");
    expect(triviaDecode("&notanentity; &amp;")).toBe("&notanentity; &");
  });

  it("decodes before clipping so an entity is never cut in half (matches desktop)", () => {
    const q = `${"a".repeat(396)}&quot;bc&quot;`;
    const [row] = triviaRows([{ results: [{ question: q, correct_answer: "x", incorrect_answers: [] }] }]).rows;
    expect(row![3]).toBe(`${"a".repeat(396)}"bc"`);
    const long = `${"b".repeat(398)}&amp;&amp;&amp;`;
    const [row2] = triviaRows([{ results: [{ question: long, correct_answer: "x", incorrect_answers: [] }] }]).rows;
    expect(String(row2![3])).toBe(`${"b".repeat(398)}&…`);
  });
});

describe("xmlDecode", () => {
  it("does not throw on an out-of-range numeric character reference", () => {
    expect(() => xmlDecode("bad &#99999999; ref &#x110000;")).not.toThrow();
    expect(xmlDecode("bad &#99999999; ok &#65;")).toBe("bad &#99999999; ok A");
  });

  it("keeps a whole FAA feed alive when one field has a bogus reference", () => {
    const xml = `<AIRPORT_STATUS_INFORMATION><Update_Time>Tue Oct 20 16:22:47 2026 GMT</Update_Time>
      <Ground_Delay><ARPT>SFO</ARPT><Reason>wind &#9999999999;</Reason><Avg>45 minutes</Avg><Max>1 hour</Max></Ground_Delay>
      </AIRPORT_STATUS_INFORMATION>`;
    const out = faaRows(xml);
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]![0]).toBe("SFO");
  });
});
