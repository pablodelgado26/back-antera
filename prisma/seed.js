import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

const prisma = new PrismaClient();

async function upsertUser({ email, name, headline, bio, accountType, password }) {
  const hashedPassword = password ? await bcrypt.hash(password, 10) : undefined;
  return prisma.user.upsert({
    where: { email },
    update: {
      name,
      headline,
      bio,
      accountType,
      ...(hashedPassword ? { password: hashedPassword } : {}),
    },
    create: {
      email,
      name,
      headline,
      bio,
      accountType,
      password: hashedPassword || await bcrypt.hash(randomBytes(32).toString("hex"), 10),
    },
  });
}

async function main() {
  await prisma.company.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      name: "Empresa Padrão",
      description: "Empresa padrão para publicação de vagas",
      location: "Brasil",
      industry: "Tecnologia",
    },
  });

  const [ana, caio, bia, leo] = await Promise.all([
    upsertUser({
      email: "ana@reservachat.com",
      name: "Ana Martins",
      headline: "Relacionamento com clientes · São Paulo, SP",
      bio: "Conectando talentos, boas ideias e oportunidades. ✨",
      accountType: "Profissional",
      password: "123456",
    }),
    upsertUser({
      email: "caio@reservachat.com",
      name: "Caio Nogueira",
      headline: "Café do Caio · Campinas, SP",
      bio: "Café especial direto de pequenos produtores.",
      accountType: "Empresa/vendedor",
    }),
    upsertUser({
      email: "bia@reservachat.com",
      name: "Beatriz Lima",
      headline: "Design gráfico · Remoto",
      bio: "Designer que transforma ideias em marcas memoráveis.",
      accountType: "Profissional",
    }),
    upsertUser({
      email: "leo@reservachat.com",
      name: "Leonardo Souza",
      headline: "Ateliê Lume · São Paulo, SP",
      bio: "Peças autorais feitas com cuidado.",
      accountType: "Empresa/vendedor",
    }),
  ]);

  const posts = [
    { author: ana, content: "Uma boa conversa abre portas que a gente nem sabia que existiam. Feliz de compartilhar e aprender com essa comunidade! 💚" },
    { author: bia, content: "Portfólio novo no ar! Estou aberta a conversar sobre projetos de identidade visual e design digital. ✨" },
    { author: caio, content: "Semana de café fresquinho por aqui ☕ Quem quiser conhecer nossos grãos, me chama no chat!" },
  ];
  const seededPosts = [];
  for (const post of posts) {
    let existing = await prisma.post.findFirst({
      where: { authorId: post.author.id, content: post.content },
    });
    if (!existing) existing = await prisma.post.create({ data: { authorId: post.author.id, content: post.content } });
    seededPosts.push(existing);
  }
  const anaPost = seededPosts.find(post => post.authorId === ana.id);
  const biaPost = seededPosts.find(post => post.authorId === bia.id);
  const demoComment = await prisma.comment.findFirst({
    where: { postId: anaPost.id, authorId: bia.id, content: "É isso! Conexões fazem toda a diferença." },
  });
  if (!demoComment) await prisma.comment.create({
    data: { postId: anaPost.id, authorId: bia.id, content: "É isso! Conexões fazem toda a diferença." },
  });
  for (const [post, user] of [[anaPost, bia], [biaPost, ana], [biaPost, caio]]) {
    await prisma.like.upsert({
      where: { postId_userId: { postId: post.id, userId: user.id } },
      update: {},
      create: { postId: post.id, userId: user.id },
    });
  }

  const jobs = [
    {
      postedById: ana.id,
      title: "Assistente de Vendas",
      companyName: "Reserva & Co.",
      description: "Buscamos alguém comunicativo para encantar clientes, apoiar o time comercial e acompanhar pedidos. Experiência com atendimento é um diferencial.",
      location: "São Paulo, SP",
      jobType: "CLT",
      workplaceType: "Presencial",
      salaryRange: "R$ 2.800 – R$ 3.400",
    },
    {
      postedById: bia.id,
      title: "Designer Júnior",
      companyName: "Estúdio Aurora",
      description: "Crie peças digitais, ajude a construir identidades visuais e cresça em um time colaborativo. Portfólio é bem-vindo.",
      location: "Brasil",
      jobType: "CLT",
      workplaceType: "Remoto",
      salaryRange: "R$ 3.200 – R$ 4.000",
    },
    {
      postedById: caio.id,
      title: "Recepcionista",
      companyName: "Casa do Café",
      description: "Recepção acolhedora, organização de agenda e apoio às rotinas da loja. Jornada de segunda a sexta.",
      location: "Campinas, SP",
      jobType: "CLT",
      workplaceType: "Presencial",
      salaryRange: "R$ 2.200 + benefícios",
    },
  ];
  for (const job of jobs) {
    const existing = await prisma.job.findFirst({
      where: { postedById: job.postedById, title: job.title, companyName: job.companyName },
      select: { id: true },
    });
    if (!existing) await prisma.job.create({ data: job });
  }

  const products = [
    {
      sellerId: ana.id,
      name: "Notebook leve 14”",
      city: "São Paulo, SP",
      price: 2499,
      oldPrice: 2999,
      emoji: "💻",
      description: "Notebook em ótimo estado, rápido para estudar e trabalhar. Acompanha carregador original.",
    },
    {
      sellerId: caio.id,
      name: "Café especial moído",
      city: "Campinas, SP",
      price: 38,
      oldPrice: 45,
      emoji: "☕",
      description: "Grãos selecionados, torra recente e notas de chocolate. Pacote de 250 g.",
    },
    {
      sellerId: leo.id,
      name: "Vela artesanal de lavanda",
      city: "São Paulo, SP",
      price: 54,
      oldPrice: 68,
      emoji: "🕯️",
      description: "Feita à mão com cera vegetal para deixar qualquer espaço mais aconchegante.",
    },
  ];
  for (const product of products) {
    const existing = await prisma.product.findFirst({
      where: { sellerId: product.sellerId, name: product.name },
      select: { id: true },
    });
    if (!existing) await prisma.product.create({ data: product });
  }

  for (const [memberA, memberB, sender, receiver, content] of [
    [ana, bia, bia, ana, "Oi, Ana! Vi sua publicação, adorei a ideia. Vamos conversar?"],
    [ana, caio, caio, ana, "Olá! Posso te contar mais sobre o café especial."],
  ]) {
    const [first, second] = memberA.id < memberB.id ? [memberA, memberB] : [memberB, memberA];
    const conversation = await prisma.conversation.upsert({
      where: { user1Id_user2Id: { user1Id: first.id, user2Id: second.id } },
      update: {},
      create: { user1Id: first.id, user2Id: second.id },
    });
    const existingMessage = await prisma.message.findFirst({
      where: { conversationId: conversation.id, content },
      select: { id: true },
    });
    if (!existingMessage) {
      await prisma.message.create({
        data: { conversationId: conversation.id, senderId: sender.id, receiverId: receiver.id, content },
      });
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: new Date() },
      });
    }
  }

  console.log("Reserva Chat: dados de demonstração criados.");
  console.log("Acesso demo: ana@reservachat.com / 123456");
}

main()
  .catch(error => {
    console.error("Erro ao criar dados de demonstração:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
