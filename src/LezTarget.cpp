#include "LezTarget.h"

#include <QCryptographicHash>
#include <QJsonObject>

#include <algorithm>

namespace lez {

static const QByteArray kBase58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

QByteArray decodeBase58(const QString &input, bool *ok)
{
    const QByteArray s = input.trimmed().toLatin1();
    QByteArray bytes;  // little-endian while building, reversed at the end
    bytes.append('\0');

    for (const char c : s) {
        const int value = kBase58.indexOf(c);
        if (value < 0) {
            if (ok) *ok = false;
            return {};
        }
        int carry = value;
        for (int j = 0; j < bytes.size(); ++j) {
            carry += static_cast<unsigned char>(bytes[j]) * 58;
            bytes[j] = static_cast<char>(carry & 0xff);
            carry >>= 8;
        }
        while (carry > 0) {
            bytes.append(static_cast<char>(carry & 0xff));
            carry >>= 8;
        }
    }

    // Each leading '1' maps to a leading zero byte.
    for (int i = 0; i < s.size() && s[i] == '1'; ++i)
        bytes.append('\0');

    std::reverse(bytes.begin(), bytes.end());
    if (ok) *ok = true;
    return bytes;
}

bool isDepositMetadata(const QByteArray &bytes)
{
    if (bytes.size() == 35)
        return bytes.startsWith(QByteArray::fromHex("010000"));
    if (bytes.size() == 66)
        return bytes.startsWith(QByteArray::fromHex("0101"));
    return false;
}

bool isDepositCode(const QString &code)
{
    if (code.trimmed().isEmpty())
        return false;
    bool ok = false;
    const QByteArray bytes = decodeBase58(code, &ok);
    return ok && isDepositMetadata(bytes);
}

QVariantMap Target::toMap(const QString &source) const
{
    return {{QStringLiteral("accountId"), accountId},
            {QStringLiteral("accountIdHex"), accountIdHex},
            {QStringLiteral("label"), label},
            {QStringLiteral("depositCode"), depositCode},
            {QStringLiteral("source"), source}};
}

namespace {
// The longest name shown, in characters.
constexpr int kMaxLabel = 80;

// Another app's name for an account as one short line, without the control and format characters
// that could reorder or hide text.
QString shownLabel(const QString &label)
{
    QString s;
    for (const char32_t c : label.toUcs4()) {
        const QChar::Category category = QChar::category(c);
        if (QChar::isSpace(c) || (category != QChar::Other_Control && category != QChar::Other_Format))
            s += QChar::fromUcs4(c);
    }
    s = s.simplified();
    if (s.size() <= kMaxLabel)
        return s;
    s.truncate(kMaxLabel - 1);
    if (s.back().isHighSurrogate())  // the cut fell inside a character
        s.chop(1);
    return s + QChar(0x2026);
}

QString encodeBase58(const QByteArray &bytes)
{
    QList<int> digits;  // the last one first
    for (const char c : bytes) {
        int carry = static_cast<unsigned char>(c);
        for (int &digit : digits) {
            carry += digit * 256;
            digit = carry % 58;
            carry /= 58;
        }
        for (; carry > 0; carry /= 58)
            digits.append(carry % 58);
    }
    // Each leading zero byte is a leading '1', the alphabet's zero.
    for (int i = 0; i < bytes.size() && bytes[i] == '\0'; ++i)
        digits.append(0);

    QString s;
    for (auto digit = digits.crbegin(); digit != digits.crend(); ++digit)
        s.append(QLatin1Char(kBase58[*digit]));
    return s;
}

// The account LEZ credits for a deposit's metadata: PublicAccountEvidence::account_id, which is
// AccountId::for_initial_key for a key and AccountId::for_public_pda for a PDA. It takes nothing
// but the metadata: an account's id is that of its first key for life, however often its key has
// changed since. The same in LEZ v0.4.0 and v0.4.1; on a LEZ that works it out otherwise, this has
// to follow, and until it does an account named with its id is refused.
QByteArray creditedAccount(const QByteArray &metadata)
{
    const auto hash = [](const char *domain, const QByteArray &data) {
        return QCryptographicHash::hash(QByteArray(domain).leftJustified(32, '\0') + data, QCryptographicHash::Sha256);
    };
    if (metadata.size() == 35)
        return hash("/LEE/v0.3/AccountId/Public/", hash("/LEE/v0.3/AccountId/Public/Schn/", metadata.mid(3)));
    return hash("/LEE/v0.2/AccountId/PDA/", metadata.mid(2));
}

// A field as text: a string as it is, nothing (absent, null, false, 0, "") as "", anything else
// as a value no channel, code or account matches.
QString text(const QJsonValue &v)
{
    if (v.isString())
        return v.toString();
    if (v.isUndefined() || v.isNull() || (v.isBool() && !v.toBool()) || (v.isDouble() && v.toDouble() == 0))
        return QString();
    return QStringLiteral("\x01");
}
}  // namespace

Target checkTarget(const QJsonValue &data, const QString &channel)
{
    Target t;
    if (!data.isObject()) {
        t.refusal = QStringLiteral("not_an_account");
        return t;
    }
    const QJsonObject o = data.toObject();
    const QString named = text(o.value(QStringLiteral("channel_id"))).toLower();
    if (!named.isEmpty() && named != channel.toLower()) {
        t.refusal = QStringLiteral("unknown_channel");
        return t;
    }
    const QString code = text(o.value(QStringLiteral("deposit_code"))).trimmed();
    if (!isDepositCode(code)) {
        t.refusal = QStringLiteral("bad_deposit_code");
        return t;
    }
    const QByteArray account = creditedAccount(decodeBase58(code, nullptr));
    const QString id = encodeBase58(account);
    const QString idHex = QString::fromLatin1(account.toHex());
    const QString namedId = text(o.value(QStringLiteral("account_id"))).trimmed();
    const QString namedIdHex = text(o.value(QStringLiteral("account_id_hex"))).trimmed().toLower();
    if ((!namedId.isEmpty() && namedId != id) || (!namedIdHex.isEmpty() && namedIdHex != idHex)) {
        t.refusal = QStringLiteral("account_mismatch");
        return t;
    }
    t.accountId = id;
    t.accountIdHex = idHex;
    t.label = shownLabel(o.value(QStringLiteral("label")).toString());
    t.depositCode = code;
    return t;
}

}  // namespace lez
