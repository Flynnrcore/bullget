import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../shared/ui/Button';
import { IconBadge } from '../../shared/ui/IconBadge';
import { AppHeader } from '@/shared/ui/AppHeader';
import './MainPage.css';

export const MainPage = () => {
  const navigate = useNavigate();
  const pageRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const sections = pageRef.current?.querySelectorAll<HTMLElement>('.page-section:not(.hero)');
    if (!sections?.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15, rootMargin: '0px 0px -8% 0px' },
    );

    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  return (
    <main ref={pageRef}>
      <AppHeader />
      <section className="brand">
        <div className="brand__logo">
          <h1>буль</h1>
          <span className="brand__wallet" role="img" aria-label="Иконка приложения Бульджет">
            <img src="/dogwallet.webp" alt="" />
            <img className="brand__wallet-zipper" src="/walletzipper.webp" alt="" />
          </span>
          <h1>джет</h1>
        </div>
        <p className="text-accent">финансы без лишних сложностей</p>
      </section>
      <section className="hero page-section">
        <div className="hero__content">
          <h2>
            Деньги под <br /> контролем.
            <br /> Планы - ближе.
          </h2>
          <p className="text-secondary">
            Учитывайте расходы, планируйте бюджет и понимайте - сколько можно потратить
          </p>
          <Button
            name="начать бесплатно →"
            css={{ marginTop: '8px' }}
            onClick={() => navigate('/register')}
          />
        </div>
      </section>
      <section className="feature-section page-section">
        <h3>Всё для спокойного бюджета</h3>
        <article className="feature-card">
          <IconBadge type="success" />
          <div>
            <h4>Расходы разделены по категориям</h4>
            <p className="text-secondary">Видно куда уходят Ваши деньги</p>
          </div>
        </article>
        <article className="feature-card">
          <IconBadge type="warning" />
          <div>
            <h4>Статистика расходов и доходов</h4>
            <p className="text-secondary">Вся картина за неделю, месяц, год</p>
          </div>
        </article>
        <article className="feature-card">
          <IconBadge type="error" />
          <div>
            <h4>Планирование бюджета</h4>
            <p className="text-secondary">Лимиты, цели и обязательные платежи</p>
          </div>
        </article>
      </section>
      <section className="analytics-section page-section">
        <div>
          <h3>Не просто цифры - понятная картина финансов</h3>
          <p className="text-secondary">
            Сравнивайте месяцы, отмечайте свои финансовые привычки и находите возможности для
            накоплений
          </p>
        </div>
        <picture className="analytics-section__image">
          <source media="(max-width: 767px)" srcSet="/chart-screen.webp" />
          <img src="/cabinet-screen.webp" alt="Обзор финансового кабинета" />
        </picture>
      </section>
      <section className="steps-section page-section">
        <h3>Как начать или 3 простых шага:</h3>
        <div className="steps-section__layout">
          <video className="mainpage-animation" autoPlay loop muted playsInline>
            <source src="/mainpage-animation.mov" type='video/mp4; codecs="hvc1"' />
            <source src="/mainpage-animation.webm" type="video/webm" />
          </video>
          <div className="steps-section__list">
            <div className="steps-section__item">
              <h2 className="text-accent">01</h2>
              <div>
                <h4>Создайте аккаунт</h4>
                <p className="text-secondary">Пару минут чтобы начать вести бюджет</p>
              </div>
            </div>
            <div className="steps-section__item">
              <h2 className="text-accent">02</h2>
              <div>
                <h4>Добавьте доходы и расходы</h4>
                <p className="text-secondary">Вносите операции в удобном формате</p>
              </div>
            </div>
            <div className="steps-section__item">
              <h2 className="text-accent">03</h2>
              <div>
                <h4>Спланируйте период</h4>
                <p className="text-secondary">
                  Установите лимиты, копите на цели и следите за прогрессом
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="cta-section page-section">
        <h3>Ваш бюджет начинается здесь</h3>
        <p className="text-accent">
          Больше осознанности, больше возможностей для того что делает Вас счастливее
        </p>
        <div className="additional_button">
          <Button
            name="начать бесплатно →"
            css={{ marginTop: '8px' }}
            onClick={() => navigate('/register')}
          />
        </div>
      </section>
    </main>
  );
};
