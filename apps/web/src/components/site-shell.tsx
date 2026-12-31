"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { Menu, ArrowUpRight } from "lucide-react";
import { Brand } from "./brand";
import { Preferences } from "./preferences";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetTitle,
  SheetClose,
} from "./ui/sheet";
import { Button } from "./ui/button";
import { text, type Locale } from "@/lib/i18n";
const github = "https://github.com/242places/242places";
export function Header({ locale }: { locale: Locale }) {
  const path = usePathname();
  const links = [
    ["explore", text(locale, "Explorer", "Explore")],
    ["congo", text(locale, "Le Congo", "The Congo")],
    ["project", text(locale, "Le projet", "The project")],
  ];
  return (
    <header className="site-header container">
      {/* The link takes its name, 242Places, from the Brand image role. */}
      <Link href={"/" + locale}>
        <Brand />
      </Link>
      <nav
        className="desktop-nav"
        aria-label={text(locale, "Navigation principale", "Main navigation")}
      >
        {links.map(([slug, name]) => (
          <Link
            key={slug}
            href={"/" + locale + "/" + slug}
            aria-current={path.includes("/" + slug) ? "page" : undefined}
          >
            {name}
          </Link>
        ))}
      </nav>
      <div className="header-actions">
        <Suspense>
          <Preferences locale={locale} />
        </Suspense>
        <a className="docs-link" href={"/docs/" + locale + "/introduction"}>
          Documentation <ArrowUpRight size={14} />
        </a>
        <Sheet>
          <SheetTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="mobile-menu"
              aria-label="Menu"
            >
              <Menu />
            </Button>
          </SheetTrigger>
          <SheetContent
            closeLabel={text(locale, "Fermer", "Close")}
            aria-describedby={undefined}
          >
            <SheetTitle>242Places</SheetTitle>
            <nav className="mobile-nav">
              {links.map(([slug, name]) => (
                <SheetClose asChild key={slug}>
                  <Link href={"/" + locale + "/" + slug}>{name}</Link>
                </SheetClose>
              ))}
              <a href={"/docs/" + locale + "/introduction"}>Documentation </a>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
export function Footer({ locale }: { locale: Locale }) {
  const groups = [
    {
      title: text(locale, "Explorer", "Explore"),
      links: [
        ["departments", text(locale, "Départements", "Departments")],
        ["communes", text(locale, "Communes", "Communes")],
        ["arrondissements", "Arrondissements"],
        ["neighborhoods", text(locale, "Quartiers", "Neighborhoods")],
        ["villages", text(locale, "Villages", "Villages")],
      ],
    },
    {
      title: text(locale, "Le projet", "The project"),
      links: [
        ["project", text(locale, "À propos", "About")],
        ["contribute", text(locale, "Contribuer", "Contribute")],
        ["contribute?type=new-place", text(locale, "Ajouter une localité", "Add a locality")],
        ["contribute?type=new-poi", text(locale, "Ajouter un lieu", "Add a place")],
        ["project#images", text(locale, "Crédits des images", "Image credits")],
        [
          "project#sources",
          text(locale, "Sources et couverture", "Sources and coverage"),
        ],
      ],
    },
  ];
  return (
    <footer className="site-footer">
      <div className="container footer-content">
        <Link href={"/" + locale}>
          <Brand />
        </Link>
        <div className="footer-intro">
          <div>
            <h2>
              {text(
                locale,
                "Le Congo, de lieu en lieu.",
                "The Congo, place by place.",
              )}
            </h2>
            <p>
              {text(
                locale,
                "Découvrez les localités et les lieux de la République du Congo.",
                "Discover the localities and places of the Republic of the Congo.",
              )}
            </p>
          </div>
          <Link className="outline-link" href={"/" + locale + "/explore?mode=pois"}>
            {text(locale, "Explorer les lieux", "Explore places")}{" "}
            <ArrowUpRight size={16} />
          </Link>
        </div>
        <div className="footer-columns">
          {groups.map((group, index) => (
            <div key={group.title}>
              <h3>{group.title}</h3>
              {group.links.map(([slug, name]) => (
                <Link
                  key={slug}
                  href={
                    "/" +
                    locale +
                    "/" +
                    (index === 0 ? "explore?resource=" + slug : slug)
                  }
                >
                  {name}
                </Link>
              ))}
            </div>
          ))}
          <div>
            <h3>{text(locale, "Développeurs", "Developers")}</h3>
            <a href={"/docs/" + locale + "/introduction"}>Documentation </a>
            <a href={"/docs/" + locale + "/cli"}>API / CLI</a>
            <a href={github}>GitHub </a>
            <a
              href={
                github +
                "/blob/main/CONTRIBUTING" +
                (locale === "fr" ? ".fr" : "") +
                ".md"
              }
            >
              {text(locale, "Contribuer sur GitHub", "Contribute on GitHub")}
            </a>
          </div>
          <div>
            <h3>{text(locale, "Préférences", "Preferences")}</h3>
            <Suspense>
              <Preferences locale={locale} />
            </Suspense>
          </div>
        </div>
      </div>
      <div className="footer-panorama">
        <picture>
          <img
            src="/images/skyline-desktop.webp"
            srcSet="/images/skyline-mobile.webp 640w, /images/skyline.webp 960w, /images/skyline-1440.webp 1440w, /images/skyline-desktop.webp 2172w"
            sizes="100vw"
            alt=""
            width="2172"
            height="724"
            loading="lazy"
          />
        </picture>
      </div>
    </footer>
  );
}
