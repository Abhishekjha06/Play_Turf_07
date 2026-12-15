import { View, Text } from "@react-pdf/renderer";
import { styles } from "./styles";
import type { InvoiceData } from "./types";

export function InvoiceFooter({ data }: { data: InvoiceData }) {
  const company = data.companyName || "PlayTurf";
  const contact = data.supportEmail || "https://play-turf.in/contact";
  const website = data.website || "https://play-turf.in";

  return (
    <View style={styles.footer}>
      <View style={styles.footerLeft}>
        <Text style={styles.footerCompany}>{company}</Text>
        <Text style={styles.footerLine}>{contact}</Text>
        <Text style={styles.footerLine}>{website}</Text>
        <Text style={styles.footerDisclaimer}>
          {data.demo ? "Demo booking record. No payment collected." : "Computer-generated invoice."}
        </Text>
      </View>
      <View style={styles.footerRight}>
        <Text style={styles.footerLink}>https://play-turf.in/terms</Text>
      </View>
    </View>
  );
}
