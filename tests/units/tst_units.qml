// Units.js's amount fields against Qt's own locale data (#140): "." and "," both work as the
// decimal mark wherever the app runs, nothing typed is dropped, and a figure that reads either
// way is asked about, never guessed. Run by `nix flake check` (checks.<system>.units in
// flake.nix).
import QtQuick
import QtTest

import "../../src/qml/Units.js" as Units

TestCase {
    name: "Units"
    // Keystrokes need the window.
    when: windowShown

    readonly property var es: Qt.locale("es_ES")
    readonly property var de: Qt.locale("de_DE")
    readonly property var en: Qt.locale("en_US")
    readonly property var fr: Qt.locale("fr_FR")
    readonly property var ch: Qt.locale("de_CH")
    readonly property var ar: Qt.locale("ar_EG")

    function lepta(text, loc) {
        return Units.toLepta(Units.normalizeInput(text, loc))
    }

    // An amount field: its validator as the views set it. Qt's regular expressions (PCRE2) are
    // not JS's, and a pattern JS takes can be one Qt refuses, which then lets nothing be typed.
    Component {
        id: amountField
        TextInput {
            property var locale
            width: 200
            height: 30
            validator: RegularExpressionValidator { regularExpression: Units.inputRegExp(locale) }
        }
    }

    // An invalid pattern only warns.
    function init() {
        failOnWarning(/QRegularExpression/)
    }

    // What the field holds after `text` is typed into it key by key.
    function typed(text, loc) {
        const field = createTemporaryObject(amountField, this, { locale: loc })
        field.forceActiveFocus()
        verify(field.activeFocus, "the field has the keyboard")
        for (let i = 0; i < text.length; ++i) {
            const c = text.charAt(i)
            // keyClick() takes ASCII only.
            if (c.charCodeAt(0) < 128)
                keyClick(c)
            else
                field.insert(field.cursorPosition, c)
        }
        verify(field.acceptableInput, "the validator takes " + field.text)
        return field.text
    }

    function test_localesAreWhatTheseTestsAssume() {
        compare(es.decimalPoint, ",")
        compare(es.groupSeparator, ".")
        compare(de.decimalPoint, ",")
        compare(en.decimalPoint, ".")
        compare(en.groupSeparator, ",")
        compare(fr.decimalPoint, ",")
        verify(fr.groupSeparator !== "." && fr.groupSeparator !== ",")
        compare(ch.decimalPoint, ".")
        compare(ar.decimalPoint, "٫")
    }

    // #140: on a Spanish system the "." of "0.01" was dropped as it was typed, and "001" sent
    // 1 TestToken.
    function test_eitherMarkIsTheDecimalMark_data() {
        return [
            { tag: "es 0.01", loc: es, text: "0.01", lepta: "10000000" },
            { tag: "es 0,01", loc: es, text: "0,01", lepta: "10000000" },
            { tag: "de 1.5", loc: de, text: "1.5", lepta: "1500000000" },
            { tag: "de 1,5", loc: de, text: "1,5", lepta: "1500000000" },
            { tag: "en 0,01", loc: en, text: "0,01", lepta: "10000000" },
            { tag: "en 0.01", loc: en, text: "0.01", lepta: "10000000" },
            { tag: "fr 0.01", loc: fr, text: "0.01", lepta: "10000000" },
            { tag: "fr 0,01", loc: fr, text: "0,01", lepta: "10000000" },
            { tag: "de_CH 0,01", loc: ch, text: "0,01", lepta: "10000000" },
            { tag: "ar 1٫5", loc: ar, text: "1٫5", lepta: "1500000000" },
            { tag: "ar 1.5", loc: ar, text: "1.5", lepta: "1500000000" },
            { tag: "es 12", loc: es, text: "12", lepta: "12000000000" },
            { tag: "es ,5", loc: es, text: ",5", lepta: "500000000" },
            { tag: "es 3.", loc: es, text: "3.", lepta: "3000000000" },
            { tag: "every lepta", loc: es, text: "0,000000001", lepta: "1" },
        ]
    }
    function test_eitherMarkIsTheDecimalMark(row) {
        compare(typed(row.text, row.loc), row.text)
        compare(Units.inputError(row.text, row.loc), "")
        compare(lepta(row.text, row.loc), row.lepta)
    }

    // A mark other than the decimal mark, three digits after it, more than zeros before.
    function test_aFigureThatReadsEitherWayIsAsked_data() {
        return [
            { tag: "es 1.000", loc: es, text: "1.000", message: "1.000 could be 1 or 1000. Type the one you mean." },
            { tag: "es 1.500", loc: es, text: "1.500", message: "1.500 could be 1,5 or 1500. Type the one you mean." },
            { tag: "de 12.345", loc: de, text: "12.345", message: "12.345 could be 12,345 or 12345. Type the one you mean." },
            { tag: "en 1,000", loc: en, text: "1,000", message: "1,000 could be 1 or 1000. Type the one you mean." },
            { tag: "en 1,250", loc: en, text: "1,250", message: "1,250 could be 1.25 or 1250. Type the one you mean." },
            { tag: "en 01,000", loc: en, text: "01,000", message: "01,000 could be 1 or 1000. Type the one you mean." },
            // Grouped with neither mark, and still read this way by many.
            { tag: "fr 1.000", loc: fr, text: "1.000", message: "1.000 could be 1 or 1000. Type the one you mean." },
            { tag: "de_CH 1,000", loc: ch, text: "1,000", message: "1,000 could be 1 or 1000. Type the one you mean." },
            { tag: "ar 1.500", loc: ar, text: "1.500", message: "1.500 could be 1٫5 or 1500. Type the one you mean." },
            { tag: "ar 1,500", loc: ar, text: "1,500", message: "1,500 could be 1٫5 or 1500. Type the one you mean." },
        ]
    }
    function test_aFigureThatReadsEitherWayIsAsked(row) {
        compare(typed(row.text, row.loc), row.text)
        compare(Units.inputError(row.text, row.loc), row.message)
        compare(Units.normalizeInput(row.text, row.loc), "")
        compare(lepta(row.text, row.loc), "")
    }

    // Read as written: the locale's decimal mark, other than three digits, only zeros before.
    function test_whatReadsOneWayIsAccepted_data() {
        return [
            { tag: "es 1,000", loc: es, text: "1,000", lepta: "1000000000" },
            { tag: "en 1.000", loc: en, text: "1.000", lepta: "1000000000" },
            { tag: "fr 1,000", loc: fr, text: "1,000", lepta: "1000000000" },
            { tag: "de_CH 1.000", loc: ch, text: "1.000", lepta: "1000000000" },
            { tag: "ar 1٫000", loc: ar, text: "1٫000", lepta: "1000000000" },
            { tag: "es 0.500", loc: es, text: "0.500", lepta: "500000000" },
            { tag: "es .500", loc: es, text: ".500", lepta: "500000000" },
            { tag: "es 1.50", loc: es, text: "1.50", lepta: "1500000000" },
            { tag: "es 1.5000", loc: es, text: "1.5000", lepta: "1500000000" },
        ]
    }
    function test_whatReadsOneWayIsAccepted(row) {
        compare(Units.inputError(row.text, row.loc), "")
        compare(lepta(row.text, row.loc), row.lepta)
    }

    // What used to be dropped key by key, leaving a smaller amount ("1,000.50" left "1,00050",
    // 1.0005), stays as typed and is no amount, with the reason.
    function test_groupingStaysAsTypedAndIsRefused_data() {
        const grouping = "Use one decimal mark, with no digit grouping."
        return [
            { tag: "en 1,000.50", loc: en, text: "1,000.50", message: grouping },
            { tag: "en 1,000,000", loc: en, text: "1,000,000", message: grouping },
            { tag: "es 1.000.000", loc: es, text: "1.000.000", message: grouping },
            { tag: "es 1.000,5", loc: es, text: "1.000,5", message: grouping },
            { tag: "hi 1,00,000", loc: Qt.locale("hi_IN"), text: "1,00,000", message: grouping },
            { tag: "a 10th decimal", loc: es, text: "0,0000000001",
              message: "No more than 9 digits after the decimal mark." },
        ]
    }
    function test_groupingStaysAsTypedAndIsRefused(row) {
        compare(typed(row.text, row.loc), row.text)
        compare(Units.inputError(row.text, row.loc), row.message)
        compare(Units.normalizeInput(row.text, row.loc), "")
        compare(lepta(row.text, row.loc), "")
    }

    // What can't change an amount is refused as it's typed; text set another way is no amount.
    function test_otherCharacters_data() {
        return [
            { tag: "space", text: "1 000", kept: "1000" },
            { tag: "symbol", text: "5 TestToken", kept: "5" },
            { tag: "minus", text: "-1", kept: "1" },
            { tag: "letters", text: "abc", kept: "" },
        ]
    }
    function test_otherCharacters(row) {
        compare(typed(row.text, es), row.kept)
        compare(Units.inputError(row.text, es), "Only digits and one decimal mark.")
        compare(Units.normalizeInput(row.text, es), "")
        compare(Units.normalizeInput(row.text, en), "")
    }

    function test_anEmptyFieldSaysNothing() {
        compare(Units.inputError("", es), "")
        compare(Units.normalizeInput("", es), "")
        compare(lepta("", es), "")
    }

    // A prefilled field (the auto-claim threshold) holds a figure its own check takes.
    function test_formatInputReadsBack_data() {
        return [
            { tag: "es 0.1", loc: es, lepta: "100000000", text: "0,1" },
            { tag: "es 1000", loc: es, lepta: "1000000000000", text: "1000" },
            { tag: "es 1234.5", loc: es, lepta: "1234500000000", text: "1234,5" },
            { tag: "en 1000", loc: en, lepta: "1000000000000", text: "1000" },
            { tag: "de 12345.678", loc: de, lepta: "12345678000000", text: "12345,678" },
        ]
    }
    function test_formatInputReadsBack(row) {
        compare(Units.formatInput(row.lepta, row.loc), row.text)
        compare(Units.inputError(row.text, row.loc), "")
        compare(lepta(Units.formatInput(row.lepta, row.loc), row.loc), row.lepta)
    }

    // Why the prefill can't be formatPlain(): grouped, 1000 tokens reads either way.
    function test_groupedFiguresAreTheAskedOnes() {
        compare(Units.formatPlain("1000000000000", en), "1,000")
        compare(Units.normalizeInput(Units.formatPlain("1000000000000", en), en), "")
    }
}
