// Zonder venster is er geen vertaling. i18next moet wel gestart zijn, anders geeft t() geen
// tekst terug en verliest elke melding haar inhoud; nu komt de Nederlandse brontekst terug.
import i18next from "i18next";

if (!i18next.isInitialized)
  void i18next.init({ lng: "nl", fallbackLng: "nl", resources: {}, initAsync: false, showSupportNotice: false, interpolation: { escapeValue: false } });
