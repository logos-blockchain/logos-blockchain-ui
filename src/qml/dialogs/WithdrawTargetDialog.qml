import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

import Logos.Theme
import Logos.Controls

import "../controls"

// blockchain.withdraw_target: another app (the LEZ app's LEZ → L1 bridge) asks for one of
// this wallet's accounts to receive a withdrawal. The person picks it here; the answer is the
// account's public key. Cancel, Esc or a click outside answer "cancelled".
LogosDialog {
    id: root

    // { address, label, … } as backend.accountRows has them.
    property var accountRows: []

    signal chosen(string publicKeyHex, string label)
    signal cancelled()

    property string pickedAddress: ""
    property bool answered: false

    function ask() {
        root.pickedAddress = ""
        root.answered = false
        root.open()
    }

    readonly property Item hostOverlay: Overlay.overlay
    parent: hostOverlay
    anchors.centerIn: parent
    modal: true
    preferredWidth: 480

    title: qsTr("Choose an account to receive it")

    onClosed: if (!root.answered) root.cancelled()

    body: ColumnLayout {
        objectName: "withdrawTargetBody"
        // The dialog itself, for tests: a popup isn't in its items' parent chain.
        readonly property var dialog: root
        spacing: Theme.spacing.medium

        LogosText {
            Layout.fillWidth: true
            text: qsTr("The LEZ app is bridging tokens to the Logos Blockchain. Choose which of "
                       + "your accounts receives them; only its public key is shared.")
            wrapMode: Text.WordWrap
            color: Theme.palette.textSecondary
            font.pixelSize: Theme.typography.secondaryText
        }

        AccountComboBox {
            objectName: "withdrawTargetAccount"
            Layout.fillWidth: true
            visible: root.accountRows.length > 0
            model: root.accountRows
            address: root.pickedAddress
            placeholderText: qsTr("Choose an account")
            onPicked: function (address) { root.pickedAddress = address }
        }

        LogosText {
            objectName: "withdrawTargetNoAccounts"
            Layout.fillWidth: true
            visible: root.accountRows.length === 0
            text: qsTr("No accounts to choose from yet: they're listed once the node is set up "
                       + "and running.")
            wrapMode: Text.WordWrap
            color: Theme.palette.warning
            font.pixelSize: Theme.typography.secondaryText
        }
    }

    leftActions: [
        LogosButton {
            objectName: "withdrawTargetCancel"
            text: qsTr("Cancel")
            onClicked: root.close()
        }
    ]
    rightActions: [
        LogosButton {
            objectName: "withdrawTargetChoose"
            variant: LogosButton.Variant.Primary
            text: qsTr("Use this account")
            enabled: /^[0-9a-fA-F]{64}$/.test(root.pickedAddress)
            onClicked: {
                let label = ""
                for (let i = 0; i < root.accountRows.length; ++i)
                    if (root.accountRows[i].address === root.pickedAddress)
                        label = String(root.accountRows[i].label || "")
                root.answered = true
                root.chosen(root.pickedAddress.toLowerCase(), label)
                root.close()
            }
        }
    ]
}
