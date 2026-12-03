import QtQuick
import QtQuick.Layouts

import Logos.Theme
import Logos.Controls

import "../Units.js" as Units

// One transfer spends at most 32 notes: its ZK signature takes one key per input
// note, capped at MAX_ZK_SIGNING_KEYS (logos-blockchain kms/keys/src/keys/zk/public.rs).
// The ledger's own cap of 255 inputs is never reached. The wallet spends the largest
// notes first. Mining pays in many tiny notes, so a mined balance can be far more
// than one transfer can carry.
//
// Under Amount this says how much one transfer can carry when the account has more
// notes than that, blocks amounts above it (overLimit), and offers Combine: a
// transfer to the same account of exactly the 32 largest notes' worth, which merges
// them into one. Each round folds 31 more notes in, since the merged note is then
// the largest. A round waits for its block before the next can start.
ColumnLayout {
    id: root

    property var backend: null
    property string address: ""          // the From account
    property string amountLepta: ""      // what's being sent
    // The From account's balance: when it changes (a send or bridge spent notes), the
    // note list is read again, so the limit shown is never the one from before.
    property string balanceLepta: ""
    property bool enabled_: true         // node ready

    readonly property int maxInputs: 32
    // Kept back from the largest notes' total to pay the fee; fees run ~0.00001.
    readonly property double feeMarginLepta: 1000000

    property int noteCount: 0
    property string maxOneTxLepta: ""
    readonly property bool limited: root.noteCount > root.maxInputs && root.maxOneTxLepta.length > 0
    readonly property bool overLimit: root.limited && root.amountLepta.length > 0
                                      && Units.compareLepta(root.amountLepta, root.maxOneTxLepta) > 0

    property bool combining: false
    property int countBeforeCombine: 0
    property int polls: 0
    property string message: ""

    // The n largest notes' total minus the fee margin: what one transfer can carry.
    function measure(notes) {
        const values = notes.map(n => Number(n.value || 0)).sort((a, b) => b - a)
        let top = 0
        for (let i = 0; i < Math.min(values.length, root.maxInputs); ++i) top += values[i]
        root.noteCount = values.length
        root.maxOneTxLepta = String(Math.max(0, Math.floor(top - root.feeMarginLepta)))
    }
    // Reads the account's notes and passes them to done(notes); nothing on failure.
    function readNotes(done) {
        const asked = root.address
        logos.watch(root.backend.getNotes(asked, ""), function (r) {
            if (asked !== root.address || !r || !r.success) return
            let notes = []
            try { notes = JSON.parse(String(r.value)).notes || [] } catch (e) { notes = [] }
            done(notes)
        }, function () {})
    }
    function refresh() {
        if (!root.backend || root.address.length === 0) { root.noteCount = 0; root.maxOneTxLepta = ""; return }
        root.readNotes(function (notes) {
            root.measure(notes)
            if (root.combining) root.checkCombined()
        })
    }
    onAddressChanged: { root.message = ""; root.refresh() }
    onBalanceLeptaChanged: root.refresh()
    onBackendChanged: root.refresh()

    function combine() {
        if (!root.backend || !root.limited || root.combining) return
        root.combining = true
        root.polls = 0
        root.message = qsTr("Combining %1 notes into one; waiting for a block…").arg(root.maxInputs)
        // Sized from the notes as they are now: a cached list can still hold notes that
        // a bridge or send has since spent, and the wallet would then reach for hundreds
        // of tiny notes to make up the difference.
        root.readNotes(function (notes) {
            root.measure(notes)
            root.countBeforeCombine = root.noteCount
            if (!root.limited) {
                root.combining = false
                root.message = qsTr("The whole balance fits in one transfer now.")
                return
            }
            logos.watch(root.backend.transferFunds(root.address, root.address, Units.canonical(root.maxOneTxLepta)),
                function (r) {
                    if (r && r.success) { combineWait.start(); return }
                    root.combining = false
                    root.message = qsTr("Couldn't combine: %1").arg(r && r.error ? String(r.error) : "")
                },
                function (e) { root.combining = false; root.message = qsTr("Couldn't combine: %1").arg(String(e)) })
        })
    }
    function checkCombined() {
        if (root.noteCount <= root.countBeforeCombine - root.maxInputs + 10) {
            root.combining = false
            combineWait.stop()
            root.message = root.limited
                ? qsTr("Combined. %1 notes left; combine again to send more at once.").arg(root.noteCount)
                : qsTr("Combined. The whole balance fits in one transfer now.")
        } else if (++root.polls >= 60) {
            root.combining = false
            combineWait.stop()
            root.message = qsTr("The combining transfer hasn't reached a block after 10 minutes. Nothing is lost; try again later.")
        }
    }
    Timer { id: combineWait; interval: 10000; repeat: true; onTriggered: root.refresh() }

    spacing: Theme.spacing.tiny
    visible: root.limited || root.message.length > 0

    LogosText {
        objectName: "noteLimitLine"
        Layout.fillWidth: true
        visible: root.limited
        wrapMode: Text.WordWrap
        textFormat: Text.StyledText
        font.pixelSize: Theme.typography.secondaryText
        color: root.overLimit ? Theme.palette.error : Theme.palette.textSecondary
        text: qsTr("Up to <b>%1</b> in one transfer: this balance is in %2 small notes, and a transfer spends at most %3.")
              .arg(Units.format(root.maxOneTxLepta)).arg(root.noteCount).arg(root.maxInputs)
    }

    RowLayout {
        Layout.fillWidth: true
        visible: root.limited || root.combining
        spacing: Theme.spacing.small
        LogosButton {
            objectName: "noteLimitCombine"
            text: root.combining ? qsTr("Combining…") : qsTr("Combine notes")
            enabled: root.enabled_ && !root.combining
            onClicked: root.combine()
        }
        LogosText {
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            font.pixelSize: Theme.typography.secondaryText
            color: Theme.palette.textTertiary
            text: qsTr("Merges the %1 largest notes into one, sent to this same account.").arg(root.maxInputs)
        }
    }

    LogosText {
        objectName: "noteLimitMessage"
        Layout.fillWidth: true
        visible: root.message.length > 0
        wrapMode: Text.WordWrap
        font.pixelSize: Theme.typography.secondaryText
        color: Theme.palette.textSecondary
        text: root.message
    }
}
