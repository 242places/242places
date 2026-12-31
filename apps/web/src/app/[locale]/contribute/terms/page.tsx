import Link from "next/link";
import { text, type Locale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";

const sections = [
  [
    "Objet des contributions",
    "What contributions are for",
    "242Places rassemble des informations sur les lieux et les divisions administratives. Les contributions aident à corriger les fiches existantes et à compléter le catalogue lorsque des lieux manquent.",
    "242Places collects information about places and administrative divisions. Contributions help correct existing records and fill gaps in the catalogue."
  ],
  [
    "Corriger une fiche",
    "Correcting a record",
    "Choisissez la fiche concernée et indiquez précisément ce qui devrait changer. Vous pouvez proposer une orthographe, corriger un rattachement ou signaler deux fiches pour la même localité. Pour un doublon, indiquez les deux fiches et expliquez pourquoi elles désignent la même localité.",
    "Select the record and explain exactly what should change. You can suggest a spelling, correct a parent territory, or report two records for the same locality. For duplicates, identify both records and explain why they refer to the same locality."
  ],
  [
    "Ajouter une localité",
    "Adding a locality",
    "Cherchez d’abord la localité sous ses différents noms. Si elle manque, indiquez son nom, sa localité de rattachement et une source. Précisez ce qui la distingue des localités homonymes.",
    "Search the catalogue, including any known alternative names. If a locality is missing, provide its name, parent locality, and a reference that helps verify its existence. Add distinguishing details when several localities share a name."
  ],
  [
    "Ajouter un lieu",
    "Adding a place",
    "Pour un hôtel, un marché ou un autre lieu, choisissez la localité la plus précise connue et la catégorie principale. Une adresse ou une position peut aider à distinguer deux établissements.",
    "For a hotel, market or other place, select the most specific known locality and the primary category. An address or position can help distinguish two places."
  ],
  [
    "Indiquer une source",
    "Citing a source",
    "Renseignez une référence aussi précise que possible. Pour un document, indiquez son titre, sa date et la page utile. Pour une source en ligne, ajoutez un lien vers le passage pertinent. Vous pouvez préciser une date lorsque l’information peut évoluer et signaler toute incertitude.",
    "Provide a reference as precisely as you can. For documents, include the title, date, and relevant page. For online sources, link to the relevant material. Add a date if the information can change and mention any uncertainty."
  ],
  [
    "Contenus et droits de tiers",
    "Third-party content and rights",
    "Partagez uniquement les éléments que vous êtes autorisé à transmettre. Un lien ou une référence suffit souvent. Les textes, cartes, photographies et autres documents de tiers gardent leurs conditions de réutilisation. Évitez de recopier un document entier ou une base de données sans avoir vérifié les conditions applicables.",
    "Share only material you are allowed to submit. A link or reference is often enough. Third-party texts, maps, photographs, and other documents retain their own reuse terms. Check applicable terms before copying an entire document or database."
  ],
  [
    "Réutilisation des apports publiés",
    "Reuse of published contributions",
    "En acceptant ces conditions, vous acceptez que vos apports originaux retenus soient publiés sous CC0 1.0, dans la mesure permise par la loi. Toute personne peut alors les copier, les modifier ou les réutiliser, y compris à des fins commerciales. Cette mise à disposition porte sur les droits que vous pouvez effectivement accorder.",
    "By accepting these terms, you agree that your original contributions selected for publication may be published under CC0 1.0 to the extent permitted by law. Anyone can then copy, modify, or reuse them, including commercially. This applies to rights you can actually grant."
  ],
  [
    "Photographies du lieu",
    "Place photographs",
    "Joignez des photos que vous avez prises. Choisissez des vues qui permettent de reconnaître le lieu et évitez les visages ou informations privées identifiables. Les photos reçues sont vérifiées avec la proposition. Les copies de revue sont redimensionnées et leurs métadonnées sont retirées.",
    "Attach photographs you took yourself. Choose views that help identify the place and avoid identifiable faces or private information. Submitted photographs are reviewed with the proposal. Review copies are resized and their metadata is removed."
  ],
  [
    "Respect de la vie privée",
    "Respecting privacy",
    "Limitez votre proposition aux informations nécessaires pour vérifier le lieu. Évitez les coordonnées personnelles, les adresses privées, les documents d’identité et toute donnée sur une autre personne qui serait sans rapport avec la fiche.",
    "Limit your proposal to what is needed to verify the place. Avoid personal contact details, private addresses, identity documents, and any unrelated information about other people."
  ],
  [
    "Examen et publication",
    "Review and publication",
    "L’équipe éditoriale examine la proposition et ses sources. Elle peut demander des précisions, refuser une proposition ou adapter la formulation. Une proposition approuvée peut apparaître dans une édition ultérieure du catalogue. Le statut de la proposition et sa présence dans une édition sont deux étapes distinctes.",
    "The editorial team reviews the proposal and its sources. It may request clarification, decline a proposal, or edit wording. An approved proposal may appear in a later catalogue edition. Proposal approval and inclusion in an edition are separate steps."
  ],
  [
    "Suivi de la proposition",
    "Tracking your proposal",
    "Après l’envoi, conservez la référence et le code privé du reçu. Ils permettent de consulter le statut pendant la période de validité du reçu. Gardez le code privé pour vous.",
    "After submission, keep the reference and private code shown on the receipt. They let you check its status while the receipt is valid. Keep the private code to yourself."
  ]
] as const;

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  return pageMetadata(locale, "/contribute/terms", text(locale, "Conditions de contribution", "Contribution terms"),
    text(locale, "Les règles pour proposer une correction ou un lieu.", "Rules for suggesting a correction or a place."));
}

export default async function ContributionTerms({ params }: Props) {
  const { locale } = await params;
  return (
    <article className="container contribution-page">
      <div className="page-head contribution-intro">
        <h1>{text(locale, "Conditions de contribution", "Contribution terms")}</h1>
        <p>{text(locale, "Les règles pour proposer une correction ou un lieu à 242Places.",
          "Rules for suggesting a correction or a place to 242Places.")}</p>
      </div>
      <div className="max-w-3xl space-y-7">
        {sections.map(([heading, englishHeading, body, englishBody]) => (
          <section key={englishHeading} className="space-y-2">
            <h2 className="text-xl font-semibold">{text(locale, heading, englishHeading)}</h2>
            <p>{text(locale, body, englishBody)}</p>
          </section>
        ))}
        <p>
          <a className="contribution-link" href={`https://creativecommons.org/publicdomain/zero/1.0/deed.${locale}`}>CC0 1.0</a>
        </p>
        <Link className="contribution-link" href={`/${locale}/contribute`}>
          {text(locale, "Revenir au formulaire", "Return to the form")}
        </Link>
      </div>
    </article>
  );
}
