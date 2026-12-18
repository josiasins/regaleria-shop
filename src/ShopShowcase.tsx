import { ArrowLeft, ArrowRight } from "@phosphor-icons/react";
import { useRef, useState, type CSSProperties } from "react";
import { StorefrontImage } from "./StorefrontImage";
import { productLink, publicLink } from "./productLinks";
import type { Product } from "./types";
import type { StorefrontSettings } from "./storefront";
import { formatMoney } from "./receipt";
import { publicProductPrice } from "./storefrontMerchandising";

export type Feature = {
  image: string;
  title: string;
  description?: string;
  action: string;
  open: () => void;
  product?: Product;
  lifestyle?: boolean;
};

export function categoryFeatures(products: Product[], openProduct: (id:string)=>void) {
  const seen = new Set<string>();
  const features: Feature[] = [];
  for (const product of products) {
    if (!product.publishable || !publicProductPrice(product)) continue;
    const image = product.imageUrl || product.imageUrls?.[0];
    if (!image || seen.has(image)) continue;
    seen.add(image);
    features.push({ image, title: product.name, description: formatMoney(publicProductPrice(product)),
      action: "Ver producto", product, open: () => openProduct(product.id) });
    if (features.length === 3) break;
  }
  return features;
}

export function ShopShowcase({ features, style, label, home = false }: {
  features: Feature[]; style?: CSSProperties; label: string; home?: boolean;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const count = features.length;
  if (!count) return null;
  const move = (index: number) => {
    const track = rail.current;
    if (!track) return;
    const target = track.children[(index + count) % count] as HTMLElement;
    track.scrollTo({left: target.offsetLeft});
  };
  return (
    <section className={home ? "sf-showcase sf-cover" : "sf-showcase sf-picks"} style={style} aria-label={label}>
      <div className="sf-slides" ref={rail} data-count={count}
        onScroll={event => {
          const track = event.currentTarget;
          const step = (track.children[1] as HTMLElement | undefined)?.offsetLeft;
          if (step) setActive(Math.max(0, Math.min(count - 1, Math.round(track.scrollLeft / step))));
        }}>
        {features.map((item, index) => {
          const Title = home && index === 0 ? "h1" : "h2";
          const content = <>
            <StorefrontImage className={item.lifestyle ? "sf-scene" : undefined} src={item.image} alt="" draggable={false}
              sizes={home && index === 0 ? "(max-width: 760px) 100vw, 64vw" : "(max-width: 760px) 100vw, 34vw"} eager={index===0} />
            <div className="sf-slide-copy">
              <Title>{item.title}</Title>
              {item.description && <p>{item.description}</p>}
              <span>{item.action} <ArrowRight size={17} weight="bold" /></span>
            </div>
          </>;
          return item.product ? (
            <a className="sf-slide" key={item.product.id} href={publicLink(productLink(item.product))}
              onClick={event=>{
                if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0) return;
                event.preventDefault();
                item.open();
              }}>{content}</a>
          ) : <button type="button" className="sf-slide" key={index} onClick={item.open}>{content}</button>;
        })}
      </div>
      {count>1 && <div className="sf-slide-controls">
        <button aria-label="Foto anterior" onClick={()=>move(active-1)}><ArrowLeft size={19}/></button>
        <div>{features.map((item,i)=><button key={i} aria-label={`Foto ${i+1} de ${count}: ${item.title}`}
          aria-current={active===i ? "true" : undefined} onClick={()=>move(i)}><span/></button>)}</div>
        <button aria-label="Foto siguiente" onClick={()=>move(active+1)}><ArrowRight size={19}/></button>
      </div>}
    </section>
  );
}

export function homeFeatures(settings: StorefrontSettings, products: Product[], openProduct: (id:string)=>void, openCatalog:(category?:string)=>void) {
  const { hero, lifestyle } = settings;
  const main = products.find(p=>p.id===hero.productId);
  const promo = products.find(p=>p.id===hero.promoProductId);
  const features: Feature[] = [];
  if (lifestyle.visible && lifestyle.imageUrl) features.push({image:lifestyle.imageUrl, title:lifestyle.title,
    description:lifestyle.description, action:lifestyle.ctaLabel, open:()=>openCatalog(), lifestyle:true});
  features.push({image:hero.imageUrl || main?.imageUrl || "", title:hero.title,
    description:hero.description, action:hero.ctaLabel, open:()=>openCatalog(main?.category)});
  features.push({image:hero.promoImageUrl || promo?.imageUrl || "", title:hero.promoTitle,
    description:hero.promoDescription, action:hero.promoCtaLabel, product:promo, open:()=>promo?openProduct(promo.id):openCatalog()});
  const featured = features.filter((f,i)=>f.image && features.findIndex(other=>other.image===f.image)===i);
  for(const product of products) {
    if(featured.length===3) break;
    if(product.imageUrl && !featured.some(f=>f.image===product.imageUrl) && publicProductPrice(product)) {
      featured.push(...categoryFeatures([product],openProduct));
    }
  }
  return featured;
}
