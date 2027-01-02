// What LatexDo knows about English prose before it has read the project: which
// words are most common, best first, and set phrases of academic writing. Both
// written for LatexDo. The project's own text always counts for more.

export const commonWords = `
the of and to in is that for we with as are this by on be from which it an or can at
our not these have has was where were their also used between each more than when its
one two using other such only all both model data then they if results method there
into may same time based different show number some use first been over while given
however most any see will following set function shown system value values models case
section figure table analysis paper approach methods problem since but proposed because
thus after they through large small training high work algorithm new study learning
performance information therefore under would order could no non obtained respectively
parameters size example during three hence about without second let several does
different distribution network higher lower less possible process many error test
effect terms energy field similar compared consider single defined important well very
those even general level point form state space known local here present provide
observed found result increase structure task input output features rate means key
experiments standard linear random average main distance within further previous
main common note available image images language neural layer layers networks dataset
datasets accuracy loss weights parameter matrix vector probability theorem proof lemma
assume condition conditions following corresponding applied require required requires
sample samples population group groups patients treatment control significant
significantly experimental theoretical numerical simulation simulations measured
measurements measure temperature density surface mass frequency range sources source
position region regions function functions equation equations solution solutions
algorithm algorithms optimization complexity efficient efficiently evaluation evaluate
evaluated compare comparison baseline baselines improve improved improvement improvements
introduce introduced propose present presented describe described demonstrate
demonstrated suggest suggests indicate indicates consistent evidence literature
recent recently existing related research researchers studies knowledge contribution
contributions limitations limitation future conclusion conclusions discussion
introduction background abstract appendix framework architecture representation
representations estimate estimated estimates estimation variance variables variable
independent dependent relationship relation relative respect particular specific
specifically especially typically usually often generally additional addition
additionally moreover furthermore finally although whereas instead rather indeed
example instance namely overall total respectively approximately exactly nearly
directly according due part whole full complete completely initial final current
second third next last left right top bottom above below before again still already
almost always never now yet just much more least best better good strong weak long short
deep early late able need needs needed make makes made take takes taken give gives
become becomes allow allows allowed include includes included including contain contains
containing consist consists depend depends lead leads leading perform performed
performs provides provided achieve achieved achieves reduce reduced reduces reduction
increased increasing decrease decreased decreasing compute computed computing
computation computational calculate calculated calculation determine determined define
definition denote denotes denoted represent represents represented correspond
corresponds select selected selection generate generated generation train trained
predict predicted prediction predictions learn learned classification detection
recognition segmentation sequence sequences sentence sentences word words text token
tokens attention encoder decoder embedding embeddings context contexts semantic
hypothesis hypotheses question questions answer answers participants participant
response responses factor factors impact influence role quality quantity property
properties characteristics feature component components element elements object objects
class classes type types category categories term length width height depth weight
volume area time times period year years day days step steps stage phase
environment environmental social economic political public health clinical medical
cell cells protein gene human people world country countries policy market
quantum particle particles magnetic electric optical physical chemical
biological mechanical dynamics dynamic static stability stable equilibrium boundary
theory theoretical principle principles concept concepts assumption assumptions
constant constraint constraints maximum minimum optimal upper bound bounds finite
infinite continuous discrete convergence converge algebra geometry topology graph
graphs node nodes edge edges tree trees path paths design designed development
developed implementation implemented application applications software hardware
user users interface tool tools code available online project
projects change changed changes changing write writes writing written writer read reads
reading developer developers development programming program programs language languages
suggestion suggestions accept accepted accepts reject rejected ask asked asks answer
answered discuss discussed discusses aim aims argue argues believe expect expected
explain explained explains explanation explore explored explores exploring investigate
investigated investigates examine examined examines address addressed addresses adopt
adopted focus focused focuses consider considers considering find finds finding findings
look looked start started starts stop end ends ended begin begins began keep keeps kept
hold holds held bring brings leave left move moved moves turn turns follow follows
followed help helps helped support supports supported work works worked working create
created creates build builds built building add added adds adding remove removed removes
replace replaced combine combined combines combination separate separated split
join group grouped order ordered list listed count counted match matched matching
collect collected collection record recorded report reported reports publish published
review reviewed reviews survey surveys interview interviews experiment experimented
test tested testing tests validate validated validation validity verify verified threat
threats bias biased reliable reliability robust robustness generalize generalizes
generalization scale scales scaling scalable cost costs time-consuming expensive cheap
fast faster slow slower easy easier easily hard harder difficult difficulty simple
simpler simply complex clear clearly unclear useful usefulness helpful effective
effectively effectiveness success successful successfully fail fails failed failure
failures correct correctly incorrect wrong true false real realistic actual actually
modern traditional typical common commonly rare rarely frequent frequently original
originally similarity similarly difference differences differ differs differently
unlike like likely unlikely able unable ability capable capability sufficient
insufficient necessary essential crucial critical key major minor primary secondary
central open closed free full empty complete partial direct indirect strong stronger
strongly weak careful carefully together alone another others everyone people person
human humans student students teacher teachers school university science scientific
scientist scientists engineer engineers engineering technology technologies technical
industry industrial company companies practice practices practical practitioners
community communities team teams author authors journal conference article articles
chapter chapters book books page pages text texts document documents documentation file
files line lines paragraph title note notes reader readers reference references citation
citations source sources version versions release repository open-source bug bugs fix
fixed issue issues commit commits module modules package packages library libraries
framework frameworks platform platforms architecture service services server client
request requests message messages network internet web page mobile device devices machine
machines computer computers memory storage database databases query queries search index
structure structures structural pattern patterns design designs goal goals purpose
objective objectives task tasks activity activities action actions behavior behaviour
decision decisions choice choices option options alternative alternatives strategy
strategies technique techniques procedure procedures protocol workflow pipeline tooling
effort efforts benefit benefits advantage advantages disadvantage drawback drawbacks
challenge challenges opportunity opportunities risk risks reason reasons cause causes
caused consequence consequences result-driven outcome outcomes conclude concludes
concluded summarize summarized summary overview perspective perspectives view views
opinion idea ideas insight insights lesson lessons topic topics aspect aspects detail
details detailed example examples case cases scenario scenarios situation situations
kind kinds sort part parts piece rest half third quarter percent percentage ratio amount
amounts total sum average median mean deviation confidence interval intervals score
scores metric metrics precision recall rate rates ranking rank ranked top
hour hours minute minutes week weeks month months century morning afternoon evening
night today early earlier late later recently currently nowadays previously formerly
often sometimes never ever once twice soon until since while during throughout across
along among amongst around behind beside beyond despite except inside outside near onto
toward towards upon versus via within without every everything something nothing anything
themselves itself himself herself ourselves myself whose whom why whether either neither
nor both yet though unless otherwise hence instead meanwhile nevertheless nonetheless
accordingly consequently subsequently additionally ultimately eventually initially
mostly mainly partly largely highly slightly roughly almost perhaps maybe certainly
come comes came coming go goes going gone went get gets getting got say says said see
sees seen saw think thinks thought want wants wanted try tries tried trying let put seem
seems seemed appear appears appeared remain remains remained happen happens occur occurs
occurred exist exists existed belong involve involves involved relate relates refer
refers referred mention mentioned name named call called calls mark marked choose
chosen chose pick prefer preferred learn learns teach understand understood
understanding know knows knew
`
  .trim()
  .split(/\s+/);

/** One phrase a line. */
export const commonPhrases = `
in this paper, we propose a new method for
in this paper, we present
in this paper, we study the
in this paper, we show that
in this paper, we introduce
in this work, we propose
in this work, we present
in this section, we describe the
in this section, we present the
in this section, we discuss
in this article, we
in this study, we
in this case, the
in this context
in this setting
in this way
in addition to the
in addition, we
in contrast to the
in contrast, the
in comparison with the
in comparison to
in particular, we
in particular, the
in practice, we
in general, the
in order to
in terms of the
in the case of
in the context of
in the presence of
in the absence of
in the following section
in the following, we
in the next section
in the previous section
in the same way
in the rest of this paper
in the literature
in the field of
in the form of
in the range of
in the number of
in the appendix
in the past few years
in recent years
in other words
in line with
in accordance with
in agreement with
in conjunction with
in response to
in spite of
in such a way that
in summary, we
in conclusion, we
in contrast with
on the other hand
on the one hand
on the basis of
on the contrary
on top of
on average
at the same time
at the end of
at the beginning of
at the level of
at least one
as well as
as a result of
as a result, the
as a function of the
as a consequence
as follows
as shown in Figure
as shown in Table
as shown in Fig
as described in Section
as discussed in Section
as illustrated in Figure
as can be seen in
as can be seen from
as opposed to
as long as
as soon as
as far as we know
as mentioned above
as compared to
for example, the
for instance, the
for the first time
for the purpose of
for the sake of
for each of the
for this reason
for this purpose
for all experiments
for more details
for further details
for future work
from the perspective of
from the point of view of
from the fact that
with respect to the
with regard to the
with the exception of
with the help of
with the aim of
with the same
with a focus on
by means of
by contrast
by using the
by the fact that
by the authors
due to the fact that
due to the lack of
because of the
because it is
according to the
based on the
based on these results
based on our
depends on the
depending on the
compared to the
compared with the
similar to the
different from the
related to the
associated with the
consistent with the
corresponding to the
respect to the
regardless of the
instead of the
rather than the
more than one
more likely to be
less likely to
the state of the art
state of the art
the number of
the fact that
the effect of
the effects of
the impact of
the use of
the role of
the results show that
the results suggest that
the results of
the results indicate that
the results are shown in
the main contributions of this paper are
the main contribution of this
the main goal of
the aim of this study
the purpose of this study
the remainder of this paper is organized as follows
the rest of this paper is organized as follows
the rest of the paper is organized as follows
the relationship between
the difference between
the differences between
the performance of
the quality of
the proposed method
the proposed approach
the training set
the test set
the validation set
the standard deviation
the majority of
the size of the
the length of the
the sum of
the set of
the lack of
the presence of
the absence of
the importance of
the development of
the authors declare that they have no
the authors would like to thank
the other hand
to the best of our knowledge
to the fact that
to the extent that
to the number of
to address this issue
to address these limitations
to address this problem
to better understand
to determine whether
to evaluate the performance of
to improve the performance
to investigate the
to overcome this
to reduce the
to this end, we
there is a
there are two main
there are several
there exists a
there has been
there is no
there is a need for
there is no significant difference between
these results suggest that
these results show that
these results indicate that
these findings suggest that
these results are consistent with
this suggests that
this shows that
this means that
this is because the
this is due to the
this is consistent with
this is in contrast to
this allows us to
this leads to
this paper is organized as follows
this paper presents
this section describes
this approach has
this can be
this work was supported by
this research was supported by
this work is licensed under
we propose a novel
we propose a new
we present a
we show that the
we find that the
we found that
we observe that the
we note that the
we assume that the
we also show that
we also find that
we also provide
we use the same
we use the following
we use a
we consider the problem of
we consider the following
we compare our method with
we compare our approach to
we compare our results
we conclude that
we demonstrate that
we denote by
we evaluate our method on
we evaluate the performance of
we introduce a
we investigate the
we describe the
we discuss the
we define the
we are interested in
we would like to thank
we will show that
we have shown that
we need to
we refer the reader to
we report the
we can see that
we thank the anonymous reviewers for their
we leave this for future work
we train our model
it is important to note that
it is worth noting that
it is well known that
it is easy to see that
it is clear that
it is possible to
it is necessary to
it is difficult to
it is not possible to
it is assumed that
it has been shown that
it can be seen that
it should be noted that
it follows that
it turns out that
it remains to
is based on the
is given by
is defined as
is defined by
is shown in Figure
is shown in Table
is similar to the
is equal to
is equivalent to
is one of the most
is the number of
is the set of
is used to
is not only
is able to
is due to the
is likely to be
is consistent with
is composed of
is known as
is described in Section
is organized as follows
is proportional to
is independent of
is related to
is associated with
is important to
are shown in Table
are shown in Figure
are given in
are based on
are used to
are presented in
are summarized in Table
are listed in Table
are consistent with
are able to
are likely to
are defined as
are similar to
can be used to
can be found in
can be seen in
can be written as
can be expressed as
can be obtained by
can be considered as
can be applied to
can be defined as
can be explained by
can be interpreted as
could be used to
may be due to
may not be
should be noted that
has been shown to
has been used to
has been widely used in
have been proposed to
have been shown to
have been used to
have the same
was used to
was carried out
was performed using
were used to
were performed using
were carried out
were able to
one of the most important
one of the main
one of the most
some of the
most of the
many of the
each of the
all of the
both of these
none of the
a wide range of
a large number of
a small number of
a number of
a set of
a variety of
a series of
a function of the
a significant increase in
a significant difference between
a better understanding of
a key role in
an important role in
an increase in
an example of
plays an important role in
play a key role in
play an important role in
not only the
not only because
but also the
but not limited to
so that the
such as the
such that the
if and only if
if there is
let us consider
let us assume that
let us denote by
without loss of generality, we assume that
under the assumption that
under the same conditions
up to a constant
until now
note that the
note that this
suppose that
assume that the
recall that the
consider the following
taken into account
take into account the
taking into account the
gives rise to
leads to a
results in a
results are shown in Table
figure shows the
table shows the
table summarizes the
section describes the
section concludes the paper
previous work has shown that
previous studies have shown that
recent studies have shown that
recent work has shown that
recent advances in
several studies have
a growing body of
an open question
further research is needed to
future work will focus on
future work could
future research should
our results show that
our results suggest that
our results indicate that
our method outperforms
our approach is based on
our main contributions are as follows
our contributions are as follows
our contributions can be summarized as follows
our experiments show that
our goal is to
our findings suggest that
experimental results show that
experiments on
extensive experiments show that
however, it is
however, there is
however, these methods
however, this approach
moreover, the
furthermore, the
therefore, we
therefore, it is
thus, the
hence, the
finally, we
first, we
second, we
similarly, the
specifically, we
additionally, we
similarly to the
although the
while the
whereas the
when compared to
statistically significant difference between
significantly higher than
significantly lower than
higher than the
lower than the
greater than the
less than the
outperforms the state of the art
machine learning
deep learning
neural network
neural networks
natural language processing
large language models
convolutional neural networks
artificial intelligence
gradient descent
mean squared error
standard deviation of
confidence interval
degrees of freedom
boundary conditions
initial conditions
differential equations
partial differential equations
monte carlo simulations
necessary and sufficient condition
upper bound on the
lower bound on the
climate change
decision making
real time
real world
dans cet article, nous proposons
dans cet article, nous présentons
dans ce travail, nous
dans cette section, nous présentons
dans le cadre de
dans le cas de
en ce qui concerne
en fonction de
en particulier
en revanche, les
en d'autres termes
par rapport à
par conséquent, il est
par exemple
à partir de
à l'aide de
afin de
ainsi que
il est important de
il est possible de
il est nécessaire de
nous avons montré que
nous montrons que
nous proposons une nouvelle
les résultats montrent que
la mise en œuvre de
la mise en place de
le nombre de
l'ensemble des
mettre en évidence
prendre en compte
tout au long de
d'une part
d'autre part
au cours de
au niveau de
ce qui permet de
`
  .trim()
  .split("\n");
