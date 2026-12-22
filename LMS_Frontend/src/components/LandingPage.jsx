import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Button, Card, Col, Layout, Modal, Row, Space, Tooltip, Typography } from 'antd';
import PropTypes from 'prop-types';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Boxes,
  Gauge,
  Mail,
  Moon,
  Phone,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import axios from 'axios';
import { useTheme } from '../context/ThemeContext';
import PatternWaves from './PatternWaves';
import './landing-page.css';

const { Title, Paragraph, Text } = Typography;
const { Header, Content, Footer } = Layout;
const RevealVisibilityContext = createContext(true);

const productImages = [
  { file: 'smart-tool-holder.png', keywords: ['smart', 'holder'] },
  { file: 'tool-crib.png', keywords: ['crib', 'inventory'] },
  { file: 'gauge-management.png', keywords: ['gauge', 'measurement'] },
  { file: 'promatrix.png', keywords: ['promatrix', 'pro matrix'] },
];

const featuredProducts = [
  {
    _id: 'smart-tool-holder',
    name: 'Smart Tool Holder',
    description: 'Connect your tool holders to a clearer view of tool condition and machine performance.',
  },
  {
    _id: 'tool-crib',
    name: 'Tool Crib',
    description: 'Bring tool inventory, availability and day-to-day crib activity into one place.',
  },
  {
    _id: 'gauge-management',
    name: 'Gauge Management Software',
    description: 'Organize gauges and keep measurement equipment information easy to find.',
  },
  {
    _id: 'promatrix',
    name: 'Promatrix',
    description: 'Work with digital dimensions and create clear, shareable measurement reports.',
  },
];

const categoryLabels = ['SMART TOOLING', 'TOOL INVENTORY', 'METROLOGY', 'DIGITAL DIMENSIONS'];

const imageIndexForProduct = (product) => {
  const name = `${product.name || ''} ${product.description || ''}`.toLowerCase();
  const matchedIndex = productImages.findIndex(({ keywords }) => keywords.some((keyword) => name.includes(keyword)));
  return matchedIndex === -1 ? null : matchedIndex;
};

const Reveal = ({ children, className = '', delay = 0, side = 'up', ...props }) => {
  const elementRef = useRef(null);
  const [isVisible, setIsVisible] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    const element = elementRef.current;
    if (prefersReducedMotion || !element || !('IntersectionObserver' in window)) {
      setIsVisible(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting);
      },
      { threshold: 0.12, rootMargin: '0px 0px -5% 0px' },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [prefersReducedMotion]);

  const offset = side === 'left'
    ? { x: -42, y: 0 }
    : side === 'right'
      ? { x: 42, y: 0 }
      : { x: 0, y: 28 };
  const hidden = { opacity: 0, ...offset, scale: 0.975, filter: 'blur(7px)' };
  const visible = { opacity: 1, x: 0, y: 0, scale: 1, filter: 'blur(0px)' };

  return (
    <RevealVisibilityContext.Provider value={isVisible || prefersReducedMotion}>
      <motion.div
        ref={elementRef}
        className={className}
        initial={prefersReducedMotion ? false : hidden}
        animate={isVisible || prefersReducedMotion ? visible : hidden}
        transition={{ duration: prefersReducedMotion ? 0 : 0.72, delay, ease: [0.22, 1, 0.36, 1] }}
        {...props}
      >
        {children}
      </motion.div>
    </RevealVisibilityContext.Provider>
  );
};

const AnimatedText = ({ text }) => {
  const isVisible = useContext(RevealVisibilityContext);
  const prefersReducedMotion = useReducedMotion();
  let characterIndex = 0;

  return (
    <span className="animated-text" role="text" aria-label={text}>
      <span aria-hidden="true">
        {text.split(/(\s+)/).map((token, tokenIndex) => {
          if (/^\s+$/.test(token)) return token;
          const wordIndex = tokenIndex / 2;
          return (
            <span className="animated-word" key={`${token}-${tokenIndex}`}>
              {Array.from(token).map((character) => {
                const index = characterIndex;
                characterIndex += 1;
                return (
                  <motion.span
                    className="animated-letter"
                    key={`${character}-${index}`}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: '0.55em', rotateX: -45 }}
                    animate={isVisible || prefersReducedMotion
                      ? { opacity: 1, y: 0, rotateX: 0 }
                      : { opacity: 0, y: '0.55em', rotateX: -45 }}
                    transition={{
                      duration: prefersReducedMotion ? 0 : 0.48,
                      delay: prefersReducedMotion ? 0 : Math.min(wordIndex * 0.055 + index * 0.018, 0.62),
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  >
                    {character}
                  </motion.span>
                );
              })}
            </span>
          );
        })}
      </span>
    </span>
  );
};

AnimatedText.propTypes = {
  text: PropTypes.string.isRequired,
};

Reveal.propTypes = {
  children: PropTypes.node.isRequired,
  className: PropTypes.string,
  delay: PropTypes.number,
  side: PropTypes.oneOf(['up', 'left', 'right']),
};

const LandingPage = () => {
  const { darkMode, toggleTheme } = useTheme();
  const [products, setProducts] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [isModalVisible, setIsModalVisible] = useState(false);
  const displayedProducts = (products.length ? products : featuredProducts)
    .map((product, index) => ({ product, imageIndex: imageIndexForProduct(product), index }))
    .sort((first, second) => (first.imageIndex ?? productImages.length) - (second.imageIndex ?? productImages.length) || first.index - second.index);

  useEffect(() => {
    document.documentElement.classList.add('landing-scroll');
    return () => document.documentElement.classList.remove('landing-scroll');
  }, []);

  useEffect(() => {
    const fetchProducts = async () => {
      try {
        const response = await axios.get('/api/products');
        setProducts(Array.isArray(response.data) ? response.data : []);
      } catch (error) {
        console.error('Failed to fetch products:', error);
      }
    };

    fetchProducts();
  }, []);

  const showProductDetails = (product) => {
    setSelectedProduct(product);
    setIsModalVisible(true);
  };

  return (
    <>
      {createPortal(
        <PatternWaves
          className="landing-page-waves"
          color={darkMode ? '#9ce7e6' : '#258b96'}
          fadeSize={0.08}
          interactive
          cursorSize={50}
          cursorStrength={0.6}
          speed={0.32}
        />,
        document.body,
      )}
      <Layout className="landing-page">
      <Header className="landing-header">
        <div className="landing-header-inner">
          <a className="brand" href="#home" aria-label="LMS home">
            <span className="brand-mark"><Boxes size={19} strokeWidth={2.2} /></span>
            <span className="brand-copy"><strong>LMS</strong><small>Precision systems</small></span>
          </a>
          <nav className="landing-nav" aria-label="Main navigation">
            <a href="#products">Products</a>
            <a href="#about">About</a>
            <a href="#contact">Contact</a>
          </nav>
          <Space size={12} className="header-actions">
            <Tooltip title={`Switch to ${darkMode ? 'light' : 'dark'} theme`}>
              <Button
                className="theme-button"
                aria-label="Toggle color theme"
                icon={darkMode ? <Sparkles size={17} /> : <Moon size={17} />}
                onClick={toggleTheme}
              />
            </Tooltip>
            <Button type="primary" className="header-login">
              <Link to="/signin">Admin sign in <ArrowUpRight size={15} /></Link>
            </Button>
          </Space>
        </div>
      </Header>

      <Content>
        <section className="landing-hero" id="home">
          <div className="hero-grid" aria-hidden="true" />
          <div className="hero-inner">
            <Reveal className="hero-copy">
              <span className="eyebrow"><span className="eyebrow-dot" /> Built for precision-led teams</span>
              <Title className="hero-title">
                <AnimatedText text="Better tools." />
                <span className="hero-title-accent"><AnimatedText text="Smarter operations." /></span>
              </Title>
              <Paragraph className="hero-description">
                One connected suite for managing the tools, gauges and software that keep your shop floor moving.
              </Paragraph>
              <Space size={14} wrap className="hero-actions">
                <Button type="primary" size="large" className="primary-cta">
                  <Link to="/signin">Explore the platform <ArrowRight size={17} /></Link>
                </Button>
                <a href="#products" className="text-cta">Meet the product suite <ArrowDown size={15} /></a>
              </Space>
              <div className="hero-proof">
                <span><BadgeCheck size={17} /> Purpose-built product suite</span>
                <span><ShieldCheck size={17} /> Admin-controlled access</span>
              </div>
            </Reveal>
            <Reveal className="hero-visual" delay={0.12} side="right">
              <div className="hero-image-frame">
                <img
                  src={`${import.meta.env.BASE_URL}products/lms-metallic-shield.png`}
                  alt="LMS metallic shield emblem"
                  className="hero-image"
                />
              </div>
              <div className="hero-image-orbit" />
            </Reveal>
          </div>
          <a href="#products" className="scroll-cue" aria-label="Scroll to products">
            <span>Scroll to explore</span><ArrowDown size={15} />
          </a>
        </section>

        <section className="intro-strip" aria-label="Platform overview">
          <div className="intro-strip-inner">
            <span className="intro-label">A connected foundation</span>
            <p>From the tool crib to the measurement bench, keep critical work in focus.</p>
            <a href="#about">Discover our approach <ArrowRight size={15} /></a>
          </div>
        </section>

        <section className="products-section" id="products">
          <div className="section-container">
            <Reveal className="section-heading">
              <span className="section-kicker">The product suite</span>
              <div className="section-heading-row">
                <div>
                  <Title level={2}><AnimatedText text="Made for the details" /><br /><AnimatedText text="that move work forward." /></Title>
                  <Paragraph>Explore purpose-built tools for precision manufacturing and product management.</Paragraph>
                </div>
                <span className="section-index">01 <i /> 04</span>
              </div>
            </Reveal>

            <Row gutter={[20, 22]} className="product-grid">
              {displayedProducts.map(({ product, imageIndex }, index) => (
                <Col xs={24} sm={12} lg={6} key={product._id || product.id || product.name}>
                  <Reveal className="product-reveal" delay={index * 0.07} side={index % 2 === 0 ? 'left' : 'right'}>
                    <Card
                      className="showcase-card"
                      hoverable
                      cover={(
                        <div className="product-image-wrap">
                          {imageIndex === null ? (
                            <div className="product-image-placeholder" aria-hidden="true">
                              <span><Boxes size={30} /><small>LMS product suite</small></span>
                            </div>
                          ) : (
                            <img
                              src={`${import.meta.env.BASE_URL}products/${productImages[imageIndex].file}`}
                              alt={`${product.name} software`}
                              loading="lazy"
                            />
                          )}
                          <span className="product-number">0{index + 1}</span>
                          <span className="product-image-arrow"><ArrowUpRight size={18} /></span>
                        </div>
                      )}
                    >
                      <Text className="product-category">{categoryLabels[imageIndex] || 'LMS PRODUCT'}</Text>
                      <Title level={4}>{product.name}</Title>
                      <Paragraph>{product.description || 'A focused solution for clearer, more efficient day-to-day operations.'}</Paragraph>
                      <Button type="link" className="product-link" onClick={() => showProductDetails(product)}>
                        Discover product <ArrowRight size={15} />
                      </Button>
                    </Card>
                  </Reveal>
                </Col>
              ))}
            </Row>
          </div>
        </section>

        <section className="about-section" id="about">
          <div className="about-inner">
            <Reveal className="about-image" side="left">
              <img
                src={`${import.meta.env.BASE_URL}products/tool-crib.png`}
                alt="Modern tool crib with organized inventory and connected tooling"
                loading="lazy"
              />
              <span className="about-image-label"><Boxes size={16} /> One view across your workflow</span>
            </Reveal>
            <Reveal className="about-copy" delay={0.1} side="right">
              <span className="section-kicker">Designed around your work</span>
              <Title level={2}><AnimatedText text="Precision deserves" /><br /><AnimatedText text="a clearer picture." /></Title>
              <Paragraph>
                LMS brings practical software solutions together, helping teams keep essential tools organized and important information close at hand.
              </Paragraph>
              <div className="about-points">
                <div><span><Gauge size={18} /></span><p><strong>Purpose-built</strong><small>Focused tools for real manufacturing workflows.</small></p></div>
                <div><span><ShieldCheck size={18} /></span><p><strong>Admin-managed</strong><small>Centralized access to your product suite.</small></p></div>
              </div>
              <Button type="primary" className="about-cta">
                <Link to="/signin">Go to admin portal <ArrowRight size={16} /></Link>
              </Button>
            </Reveal>
          </div>
        </section>

        <section className="contact-section" id="contact">
          <Reveal className="contact-panel">
            <div className="contact-icon"><Mail size={22} /></div>
            <span className="section-kicker">Let’s get connected</span>
            <Title level={2}><AnimatedText text="Have a question" /><br /><AnimatedText text="about the right tools?" /></Title>
            <Paragraph>
              Our admin team can help with product information, licensing and access. Sign in to reach the right place.
            </Paragraph>
            <div className="contact-details">
              <span><Phone size={16} /> Product &amp; license enquiries</span>
              <span><ShieldCheck size={16} /> Secure admin access</span>
            </div>
            <Button type="primary" size="large" className="contact-cta">
              <Link to="/signin">Contact the admin team <ArrowRight size={17} /></Link>
            </Button>
            <span className="contact-note">Administrator sign-in required</span>
          </Reveal>
        </section>
      </Content>

      <Footer className="landing-footer">
        <a className="brand footer-brand" href="#home">
          <span className="brand-mark"><Boxes size={17} /></span>
          <span className="brand-copy"><strong>LMS</strong><small>Precision systems</small></span>
        </a>
        <span>Software solutions for precision-led teams.</span>
        <span>© {new Date().getFullYear()} LMS. All rights reserved.</span>
      </Footer>

      <Modal
        title={selectedProduct?.name}
        open={isModalVisible}
        onCancel={() => setIsModalVisible(false)}
        footer={[
          <Button key="close" onClick={() => setIsModalVisible(false)}>Close</Button>,
          <Button key="contact" type="primary">
            <Link to="/signin">Contact admin</Link>
          </Button>,
        ]}
        width={720}
      >
        {selectedProduct && (
          <div className="product-modal-content">
            <Paragraph>{selectedProduct.description || 'Explore this solution with our admin team.'}</Paragraph>
            {Array.isArray(selectedProduct.features) && selectedProduct.features.length > 0 && (
              <>
                <Title level={5}>Features</Title>
                <ul>{selectedProduct.features.map((feature, index) => <li key={`${feature}-${index}`}>{feature}</li>)}</ul>
              </>
            )}
            {selectedProduct.systemRequirements && (
              <>
                <Title level={5}>System requirements</Title>
                <Paragraph>{selectedProduct.systemRequirements}</Paragraph>
              </>
            )}
            {Array.isArray(selectedProduct.licenseTypes) && selectedProduct.licenseTypes.length > 0 && (
              <>
                <Title level={5}>License types</Title>
                <ul>{selectedProduct.licenseTypes.map((license, index) => (
                  <li key={`${license.type}-${index}`}>{license.type} ({license.duration} days)</li>
                ))}</ul>
              </>
            )}
          </div>
        )}
      </Modal>
      </Layout>
    </>
  );
};

export default LandingPage;
